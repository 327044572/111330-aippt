> **📥 工具箱下载地址（Windows / macOS / Android）**：[https://111330.com](https://111330.com)  
> **🌐 官方网站 / 官网地址**：[https://111330.com](https://111330.com)

# AI一键生成可编辑PPT演示工坊 (`com.111330.aippt`)

灵感来自 Presenton 与 PPTist 的桌面级原生演示文稿工坊：只需输入一个主题、粘贴 Markdown 笔记或导入 `.md / .txt / .docx / .pdf` 文档，即可流式生成结构完整、排版精致且 **100% 原生可编辑的 `.pptx` 演示文稿**（兼容 Microsoft PowerPoint / WPS Office / Keynote / LibreOffice）。

## 核心特性

1. **5 大 AI 协议 + 17 种预设引擎**：
   - 完整支持 `openai-chat`、`openai-responses`、`anthropic`、`gemini`、`ollama` 协议
   - 内置 DeepSeek、通义千问、豆包火山方舟、智谱 GLM、Kimi、SiliconFlow、OpenAI、Claude、Gemini、OpenRouter、Groq、StepFun、MiniMax、LM Studio、Ollama 等预设
   - 支持流式大纲生成、单页 AI 润色/改写、AI 演讲备注生成、模型列表自动拉取与连通性测试
   - 内置**免 Key 离线 Markdown 直转 PPT**，无 API Key 也能一键将笔记和表格转为多版式演示文稿

2. **纯 Node 零依赖原生 OOXML `.pptx` 引擎**：
   - 严格生成 16:9 标准 PresentationML 包（含 `[Content_Types].xml`、动态主题 `theme1.xml`、母版、版式、独立备注页 `notesSlides`、PNG/JPEG 嵌入图片、矢量圆角卡片、KPI 指标块、横向时间轴与原生 `<a:tbl>` 数据表格）
   - 导出后所有文字、色块、图表卡片与表格均可直接在 PowerPoint / WPS 中自由修改

3. **16 套精选视觉主题 × 8 大专业版式**：
   - 主题：商务深蓝、科技暗夜、极简留白、苹果发布黑、国潮朱砂、清新薄荷、学术典雅、金融金黑、小红书暖橙、莫兰迪灰、极光幻紫、松林墨绿、樱花粉韵、蔚蓝海洋、杂志摩卡、赛博霓虹
   - 版式：封面页、目录导航、双栏对比、三卡片要点、数据 KPI 看板、时间轴路线、原生表格页、致谢封底

4. **16:9 交互式画布工作台**：
   - 左侧缩略图管理（增/删/复制/上下排序）
   - 中间所见即所得原地编辑（标题、副标题、卡片、KPI、时间轴、表格直接点击即改）
   - 顶部 16 主题一键实时瞬切、底部演讲备注编辑、全屏放映模式（支持方向键翻页与备注开关）
   - 一键导出 `.pptx`、独立可放映 `.html` 演示包及 `.md` 大纲

---

> **运行时说明**：源码中引用的共享 `kit/` 目录由 111330.com 工具箱客户端运行时统一提供，不包含在本插件独立仓库内。
