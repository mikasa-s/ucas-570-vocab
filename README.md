# 国科大-570词词卡

从《学术词汇570词（带中文释义）》制作的离线学习应用。包含原 PDF 的 10 组、570 个词条和 1,140 对双语例句，可在浏览器中学习，也可安装到支持 PWA 的设备上。

## 开始学习

- **电脑快速打开**：解压后双击 `index.html`。这种方式可以使用本地词库；可用的设备存储与发音取决于浏览器。建议用下述 localhost 或 HTTPS 方式测试 PWA。
- **电脑本地 PWA**：在项目文件夹内运行 `python -m http.server 8000 --bind 127.0.0.1`，浏览器访问 `http://127.0.0.1:8000/`。端口固定时进度会保存在同一来源。
- **iPhone / iPad**：用 Safari 打开部署后的 HTTPS 链接，点分享，选择「添加到主屏幕」。首次联网打开后，等待顶部出现「离线包就绪」。
- **Android / 电脑**：在 Chrome 或 Edge 打开 HTTPS 链接，在地址栏或菜单选择「安装应用 / 添加到主屏幕」。不同浏览器版本显示的名称有所不同。
- **卡片操作**：点击显示释义，手机可在卡片上左右滑动。电脑可用 ←、→ 换词，焦点在正文时空格翻卡。

词库与界面会在首次成功加载时缓存。断网后仍可翻卡、做题、查看统计和备份数据。「设置 → 朗读声音」可试听两套美式语音和设备提供的英语语音。默认播放内置美式女声，音频不可用时尝试系统英语。每套声音包含 570 个词与 1,140 句例句。可单独下载 570 个单词，或下载整套单词和例句。整套下载也会先缓存单词。中途断网后，重新点击下载即可继续。音频来源见 `audio/NOTICE.md`。

## 复习与迁移

- 每次翻卡后按实际回忆程度选择「陌生」「模糊」「熟悉」「已掌握」。应用使用 SM-2 的易度因子、1 天和 6 天起始间隔及按易度增长的后续间隔。失败会重置连续成功次数并安排次日复习。应用将四档映射到 1、2、4、5 分。
- 收藏或评为陌生、模糊的词会进入生词本；答错的词进入错词本，再次答对后退出错词本。练习成绩与自评分别记录，间隔计划以卡片自评为准。
- 在「设置」导出 JSON，再在另一设备同一应用导入。导入按事件 ID 合并，重复导入不会加倍。浏览器可能在清除站点数据时移除本地记录，定期导出备份。
- 近 7 天学习量按每天评过的不同词数统计。今日到期数包含逾期词，复习到期按当地日历日期显示。

## 免费 HTTPS 部署

可使用 GitHub Pages。GitHub Free 的分支发布方案使用公开仓库，确认可以公开词库后再上传。

1. 建立一个公开仓库，将 `index.html`、`styles.css`、`app.js`、`core.js`、`voice.js`、完整的 `audio/` 文件夹、`words.js`、`sw.js`、`manifest.webmanifest`、三个图标 PNG 和 `CMUDICT-LICENSE.txt` 上传至仓库根目录。学习记录备份留在本机。
2. 打开仓库 **Settings → Pages**，选 **Deploy from a branch**，选择 **main / root** 并保存。
3. 用 Pages 给出的 HTTPS 地址打开应用。保留完整的相对目录结构，应用也支持部署在仓库的子路径。

[GitHub Pages 发布源说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 维护词库

- `words.js` 独立保存词库。每条 `word` 和 `original` 对应 PDF 的原词形和中文释义；`us`、`ipa`、`zh`、`en`、`examples`、`collocations`、`contrast`、`forms`、`memory` 是扩充内容。
- `id` 格式为「组号-组内序号」，用于匹配历史进度。保留已有 ID；调整例句时一并修改相应 `cloze` 的句子片段、译文和接受答案。发布更新时修改 `sw.js` 的版本号，关闭旧页面后重新打开以激活新缓存。
- 可用 `node verify.cjs` 自检词库结构、复习间隔和全部语音。更新原始音频及 `audio/index.js` 后，用 `node verify.cjs --build-audio-packs` 重新生成离线分组。应用运行时只用浏览器内置接口，无需安装依赖。
- 发音参考 [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict)，转换为美式 IPA，部分多词性词单独标注读音。版权与许可见 `CMUDICT-LICENSE.txt`。原词表与中文原释义来自用户 PDF，补充的英文释义、例句与用法提示为本词库编写。
- 复习算法参考 [SuperMemo SM-2](https://super-memory.org/english/ol/sm2.htm)。缓存和安装参考 [PWA 安装文档](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)。

