import os, sys, json, re, uuid, logging, time
import requests
from flask import Flask, request, Response, stream_with_context, jsonify, send_from_directory
from flask_cors import CORS

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S"
)
log = logging.getLogger("ai chat")

app = Flask(__name__)
CORS(app)

FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")

@app.before_request
def log_request():
    request._start = time.time()
    log.info("-> %s %s", request.method, request.path)

@app.after_request
def log_response(resp):
    elapsed = time.time() - request._start
    log.info("<- %s %s -> %s (%.0fms)", request.method, request.path, resp.status_code, elapsed * 1000)
    return resp

@app.errorhandler(404)
def not_found(e):
    log.warning("404 %s %s", request.method, request.path)
    return jsonify({"error": "not found"}), 404

@app.errorhandler(Exception)
def log_error(e):
    if hasattr(e, "code") and e.code == 404:
        return not_found(e)
    log.error("!!! %s %s: %s", request.method, request.path, e, exc_info=True)
    return jsonify({"error": str(e)}), 500

@app.route("/favicon.ico")
def favicon():
    return "", 204

@app.route("/")
def index():
    return send_from_directory(FRONTEND_DIR, "index.html")

@app.route("/css/<path:filename>")
def css(filename):
    return send_from_directory(os.path.join(FRONTEND_DIR, "css"), filename)

@app.route("/js/<path:filename>")
def js(filename):
    return send_from_directory(os.path.join(FRONTEND_DIR, "js"), filename)

DEFAULTS = {
    "endpoint": "https://api.openai.com/v1/chat/completions",
    "model": "gpt-3.5-turbo"
}

def build_prompt(campaign, modules):
    prompt = "你是一位TRPG游戏主持人，用中文回答。\n\n"
    if campaign.get("title"):
        prompt += "故事标题：" + campaign["title"] + "\n\n"
    if campaign.get("overview"):
        prompt += "故事背景：" + campaign["overview"] + "\n\n"
    prompt += "世界要素：\n"
    cats = {"map": "地点", "character": "角色", "items": "物品", "events": "事件", "records": "记录"}
    for ck, cn in cats.items():
        entries = modules.get(ck, [])
        unlocked = [e for e in entries if not e.get("locked")]
        if unlocked:
            prompt += "\n" + cn + "：\n"
            for e in unlocked:
                prompt += "- " + (e.get("name", "") or "") + "：" + (e.get("description", "") or "") + "\n"
    prompt += (
        "\n输出格式要求：\n"
        "1. 用【STORY】...【/STORY】包含故事叙述\n"
        "2. 用【OPTIONS】...【/OPTIONS】包含玩家选项，每行一个，用数字开头\n"
        "3. 每次回复必须包含【STORY】和【OPTIONS】\n"
        "4. 当故事推进到下一个重要节点时，在回复末尾附近添加[ADVANCE]\n"
        "5. 引导玩家体验完整的冒险故事\n"
    )
    return prompt

def parse_options(text):
    options = []
    for line in text.split("\n"):
        line = line.strip()
        if not line:
            continue
        # Match numbered options: 1. text, 1、text, (1) text, ① text, - text, * text
        match = re.match(r"^[\d]+[\.\、\)\）]\s*(.+)", line)
        if not match:
            match = re.match(r"^[\(（]?[\d]+[\)\）]\s*(.+)", line)
        if not match:
            match = re.match(r"^[①②③④⑤⑥⑦⑧⑨⑩]\s*(.+)", line)
        if not match:
            match = re.match(r"^[\-\*]\s*(.+)", line)
        if match:
            options.append(match.group(1).strip())
    return options

@app.route("/api/chat", methods=["POST"])
def chat():
    data = request.json or {}
    message = data.get("message", "").strip()
    api_config = data.get("api_config", {})
    user_modules = data.get("modules", {})
    campaign = data.get("campaign", {})
    history = data.get("history", [])
    mode = data.get("mode", "chat")

    if not message:
        return jsonify({"error": "消息不能为空"}), 400
    if not api_config.get("key"):
        return jsonify({"error": "请先配置API Key"}), 400

    if mode == "play":
        system_prompt = build_prompt(campaign, user_modules)
    else:
        system_prompt = "你是一位AI助手，用中文回答用户的问题。保持简洁自然。"

    messages = [{"role": "system", "content": system_prompt}] + history[-50:] + [{"role": "user", "content": message}]

    def generate():
        full_text = ""
        try:
            resp = requests.post(
                api_config.get("endpoint", DEFAULTS["endpoint"]),
                headers={
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + api_config.get("key", "")
                },
                json={
                    "model": api_config.get("model", DEFAULTS["model"]),
                    "messages": messages,
                    "stream": True,
                    "temperature": 0.7
                },
                stream=True,
                timeout=120
            )
            resp.raise_for_status()
            log.info("AI API connected, streaming mode=%s", mode)

            for line in resp.iter_lines():
                if line:
                    decoded = line.decode("utf-8")
                    yield decoded + "\n\n"
                    if decoded.startswith("data: ") and decoded != "data: [DONE]":
                        try:
                            chunk = json.loads(decoded[6:])
                            delta = chunk.get("choices", [{}])[0].get("delta", {}).get("content", "")
                            if delta:
                                full_text += delta
                        except Exception as e:
                            log.warning("SSE parse chunk: %s", e)

            if mode == "play":
                log.info("Play response %d chars, story=%s options=%s advance=%s",
                         len(full_text),
                         bool(re.search(r"【STORY】", full_text)) or bool(re.search(r"【故事】", full_text)),
                         bool(re.search(r"【OPTIONS】", full_text)),
                         "[ADVANCE]" in full_text)

            if mode == "play":
                story_match = re.search(r"【STORY】([\s\S]*?)【/STORY】", full_text)
                if not story_match:
                    story_match = re.search(r"【故事】([\s\S]*?)【/故事】", full_text)
                if not story_match:
                    story_match = re.search(r"【叙述】([\s\S]*?)【/叙述】", full_text)

                options_match = re.search(r"【OPTIONS】([\s\S]*?)【/OPTIONS】", full_text)
                if not options_match:
                    options_match = re.search(r"【选项】([\s\S]*?)【/选项】", full_text)
                if not options_match:
                    options_match = re.search(r"【选择】([\s\S]*?)【/选择】", full_text)

                has_advance = "[ADVANCE]" in full_text

                story = story_match.group(1).strip() if story_match else ""
                if not story:
                    story = re.sub(r"【[^】]*】", "", full_text)
                    story = re.sub(r"\[ADVANCE\]", "", story)
                    story = story.strip()
                options = parse_options(options_match.group(1)) if options_match else []

                # Fallback: parse numbered options from story text if no explicit options found
                if not options and story:
                    options = parse_options(story)
                # Final fallback: parse numbered options from full text
                if not options:
                    options = parse_options(full_text)

                metadata = {
                    "type": "metadata",
                    "story": story,
                    "options": options,
                    "has_advance": has_advance
                }
                log.info("Metadata: %d options, story=%d chars, advance=%s", len(options), len(story), has_advance)
                yield "data: " + json.dumps(metadata, ensure_ascii=False) + "\n\n"

        except requests.exceptions.Timeout:
            log.warning("Upstream API timeout")
            yield "data: " + json.dumps({"type": "error", "message": "AI请求超时，请检查网络或API地址"}, ensure_ascii=False) + "\n\n"
        except requests.exceptions.HTTPError as e:
            detail = ""
            try:
                detail = resp.json().get("error", {}).get("message", "")
            except:
                pass
            log.warning("Upstream HTTP %d: %s", resp.status_code, detail or e)
            msg = ("API错误: " + detail) if detail else ("HTTP " + str(resp.status_code))
            yield "data: " + json.dumps({"type": "error", "message": msg}, ensure_ascii=False) + "\n\n"
        except Exception as e:
            log.error("Stream error: %s", e, exc_info=True)
            yield "data: " + json.dumps({"type": "error", "message": str(e)}, ensure_ascii=False) + "\n\n"

    return Response(stream_with_context(generate()), mimetype="text/event-stream")

@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    log.info("=" * 40)
    log.info("后端启动 http://127.0.0.1:%d", port)
    log.info("前端访问 http://127.0.0.1:%d", port)
    log.info("=" * 40)
    app.run(host="127.0.0.1", port=port, debug=True)
