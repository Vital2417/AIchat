# AIchat — TRPG 剧情助手

## 环境要求

- Python 3.8+
- 现代浏览器（Chrome/Firefox/Edge）

## 安装与运行

### 1. 安装后端依赖

```bash
pip install -r requirements.txt
```

### 2. 启动后端

**方式一（推荐）：** 双击 `start.bat`

**方式二：** 命令行

```bash
cd backend
python app.py
```

后端默认运行在 `http://127.0.0.1:5000`。

### 3. 打开前端

浏览器访问 `http://127.0.0.1:5000`（**不要直接用浏览器打开 index.html**）。

## 配置

点击右上角齿轮图标，填写以下三项：

| 配置项 | 说明 | 示例 |
|--------|------|------|
| API 地址 | OpenAI 兼容接口地址 | `https://api.openai.com/v1/chat/completions` |
| API Key | 接口密钥 | `sk-...` |
| 模型 | 模型名称 | `gpt-3.5-turbo`、`gpt-4o` |

## 快速使用

**普通对话** — 在右侧聊天栏直接输入消息

**剧情模式**：
1. 点左侧栏「导入」上传 TXT 剧本
2. 点左侧栏「Play」
3. 点「开始冒险」启动剧情
4. 在选项按钮中选择前进方向
