# MemOS Project Memory Playground

这是一个演示跨会话共享项目记忆的 Web 应用。你先以组织者的身份定下部门周会安排，再切到新同事或部门助理的会话，看看助手能否回答第一次参会要准备什么，或者根据同一份安排写出一条群提醒。

三个角色各有独立会话，共用一个项目空间（Space）。WorkBuddy、Claude 和 ChatGPT 是界面中的模拟工作场景，直接在浏览器里就能体验。

## 快速启动

使用 Node.js 20 或更高版本。项目只使用 Node.js 内置模块，克隆后可以直接启动。

```bash
git clone https://github.com/shinetata/Project-Memory-PlayGround.git
cd Project-Memory-PlayGround
npm start
```

- [本地示例](http://127.0.0.1:4177/?example=1)使用预设规则生成回复，无需 API Key，也无需联网。
- [主页面](http://127.0.0.1:4177/)可连接 MemOS 和大模型，体验真实的记忆整理和检索。

## 体验部门周会

1. **组织者 · WorkBuddy**。选择开会时间、地点和会前准备，点击「确认安排」。连接 API 后，按钮显示为「确认并生成记忆」，等记忆整理完成再切换角色。点击「查看讨论」可以回看确认安排前的讨论。
2. **新同事 · Claude**。切到新同事的会话，发送预填问题，问第一次参加周会的时间、地点和准备事项。
3. **部门助理 · ChatGPT**。切到部门助理的会话，发送预填问题，请助手起草一条发在群里的周会提醒。

预填问题里没有具体安排。可以把默认的周一 10:00、502 会议室、会前交一页周报换成其他选项，再核对回答是否跟着变化。点开回复下方的项目记忆入口，可以查看本轮引用的内容和可用的来源。右侧「记忆动态」用来查看共享 Space 里的记忆。

## 连接 MemOS 和大模型

在主页面点击「配置 API」，填写以下内容，再点击「连接并创建 Space」。

| 配置项 | 填写内容 |
| --- | --- |
| MemOS API Key | 有权创建 Space、读写项目记忆的 MemOS 密钥 |
| API 地址（Base URL） | 兼容 OpenAI Chat Completions 的公网 HTTPS 地址，例如 `https://api.example.com/v1` |
| 模型名称 | 服务商提供的模型 ID |
| 大模型 API Key | 对应模型服务的密钥，与 MemOS 密钥分开填写 |

连接时会创建一个新的 Space。点击「确认并生成记忆」后，Demo 将预置的 7 轮讨论和你确认安排的最后一轮逐轮提交给 MemOS。这个过程会使用 MemOS 额度，讨论中的回复为预设内容。

新同事或部门助理每次发送消息时，Demo 会用当前问题在共享 Space 检索一次项目记忆，将本轮检索结果和当前角色的会话上下文交给同一个配置好的模型，再将问题和回复一起提交给 MemOS。检索命中主题时，模型可以使用主题里的当前做法和独立的主题摘要。MemOS 异步整理记忆，页面会显示处理进度。

## 重新体验与断开连接

- **重新体验**会回到组织者的页面。本地示例只清空当前页面的示例记忆、对话和草稿。连接云端时，确认后会清空当前 Space 的全部项目记忆，并清除 Demo 中的对话和草稿。云端清空无法撤销，Space 和 API 配置会保留。
- **断开连接**会清除本机服务内存中的密钥和对话视图，保留云端数据。闲置约两小时或重启服务后也需要重新连接。每次新连接都会创建一个新的 Space。

## 本机调试与测试

服务监听 `127.0.0.1`，可通过 `PORT` 修改端口。普通启动默认使用 `4177`，MemOS API 地址默认为 `https://memos.memtensor.cn/api/openmem/v1`，可通过 `MEMOS_API_BASE` 指定。

需要在本机复用 API 配置时，建议用 Node.js 22 或更高版本，在仓库根目录创建 `.env.local`，填入以下配置。该文件由 Git 忽略，macOS 和 Linux 上请将权限设为 `600`。普通的 `npm start` 不读取此文件。

```dotenv
MEMOS_API_BASE=https://memos.memtensor.cn/api/openmem/v1
MEMOS_API_KEY=your-memos-api-key
MODEL_BASE_URL=https://api.example.com/v1
MODEL_NAME=your-model-id
MODEL_API_KEY=your-model-api-key
```

- `npm run debug` 启动读取本机配置的 Web 页面，默认地址为 [http://127.0.0.1:4180/](http://127.0.0.1:4180/)。
- `npm run debug:meeting` 使用本机配置创建测试 Space，跑完默认周会流程，并在终端输出生成的记忆、两次提问的召回结果和模型回复。此命令会调用 MemOS 和模型服务。
- `npm test` 使用模拟接口运行自动化测试，无需密钥。
