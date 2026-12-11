# I2 续接整合验证 / Stop report

- taskId：I2
- 状态：验证和最小修复完成；保留既有失败及超时风险，不是全绿发布结论。
- 工作树：`D:/VS项目/漫画预设/integrations/igs-wt-integ`，分支 `zl/p6-integration`。
- 起始 HEAD：`11bc9c682110aab55d144431eae172d748c7a4ad`；起始 status 干净，无前任未提交产物。
- 已有整合提交：`ba9187ac` 合并 outcome-art（含 `c7c41854`），`11bc9c68` 恢复寒冷地堡目的地图与焦距。
- 本轮提交：修复同伴 visit 标题关键词误命中陌生人结果图，补回归断言，保存真实截图和验证证据。最终提交号见交付消息及 `git log`。

## 已读证据与调用方审计

以下行号为本轮审计时源码行号。搜索使用 `git grep` 补全工具最初只返回 bootstrap 文件的不完整索引；共 13 个实际调用，另有定义与 import。

| file:line（相对 app/src） | UI 用途 | 结论 |
|---|---|---|
| core/bootstrap-survival.js:1963 | presentEventOutcomeModal，营地/HUD 结果弹窗 fallback | 可用 outcome 图 |
| core/bootstrap-survival.js:2136 | 预选处置结算 outcomeModal | 可用 outcome 图 |
| core/bootstrap-survival.js:2276 | 沉浸事件剧情结案 outcomeModal | 可用 outcome 图 |
| core/bootstrap-survival.js:2372 | 强制结案 outcomeModal | 可用 outcome 图 |
| visual/survival/camp-panel.js:2809 | 压境危机结算弹窗 payload | 可用 outcome 图 |
| visual/survival/camp-panel.js:2845 | 袭击结算弹窗 payload | 可用 outcome 图 |
| visual/survival/camp-panel.js:2867 | 营地骚动结算弹窗 payload | 可用 outcome 图 |
| visual/survival/camp-panel.js:2885 | 技能检定结果弹窗 payload | 可用 outcome 图 |
| visual/survival/camp-panel.js:7581 | resolvedEventOutcome 结果弹窗 fallback | 可用 outcome 图 |
| visual/survival/camp-panel.js:7708 | 事件/同伴交互弹窗头图（并非结果已结算） | 属于弹窗头图复用，不是目的地/阅读器；同伴 visit 不应匹配陌生人分支，本轮修复 |
| visual/survival/camp-panel.js:7764 | 废土基石完成后三选一弹窗 | 弹窗头图复用，不影响场景背景 |
| visual/survival/camp-panel.js:8716 | 压境威胁触发弹窗头图（结算前） | 弹窗头图复用，不影响场景背景 |
| visual/survival/survival-igs-hud.js:1513 | HUD 结果弹窗 fallback | 可用 outcome 图 |
| visual/survival/camp-panel.js:669 | bgColdNight 目的地卡 | 使用 getDestinationBgSpec('cold_bunker', '')，无 outcome 调用 |
| visual/survival/camp-panel-icons.js:228-229 | cold_bunker/bgColdNight/cold_night 映射 | bg-cold-night-shelter.webp，56% 54%，保持隔离 |
| survival/survival-bg-catalog.js:8,25-28,108-109 | 阅读器据点背景/已建营兜底 | 保留 bg-brick-kiln-camp.webp，不被 outcome 图覆盖 |

已读 camp-panel-icons、bootstrap 四个调用、camp-panel 全部调用周边、HUD modal、survival-bg-catalog、idb-connection、image-cache-store、tavern-image-cache 错误分支、automatic-recovery、相关测试与预览入口。阅读器背景隔离已有 survival-bg-cache.test.js:733-734 行为断言；地堡隔离已有 m2-polish 断言。

### 最小实现及影响范围

`camp-panel-icons.js:296`：陌生人分支增加 `k !== 'visit'`，即使同伴标题含“来访/敲门”等词也不进入 stranger_visitor；没有改变其他事件分类顺序。m2-polish 新增“同伴来访，敲门邀你谈心”断言。仅运行时文件 1 个、测试文件 1 个；未改存档/schema、阅读器背景素材、版本或发布文件。

## IDB .code 共享模块影响

- 搜索定位 createIdbConnection 使用者：archive-download、cg-gallery-store、cg-index-store、generated-asset-store、illustration-store、image-cache-store、media-state-store、photo-album、survival-bg-cache。
- image-cache-store 仅代理 open/transact，不按 `.code` 分流；tavern-image-cache 使用 message 记录 lastError，catch/rethrow 或原有 fallback，不读取新增 code。
- `idb-open-failed/idb-tx-failed/idb-tx-aborted` 只标记无底层 IDB error 的合成 Error；原生错误不被覆盖。连接恢复仍按 name/message 判断。
- automatic-recovery 会优先把 code 写到诊断 reason：因此新增 code 有**可观察的诊断字段变化**，不是完全无行为变化；没有证据表明聊天图缓存的驱逐、重试或数据读写策略被改变。
- 同一 I1 提交还将 signal-aborted transaction 和末尾 media-stopped 统一为 AbortError/media-stopped，取消语义更明确；已关闭/取消的事务不应继续返回成功。这不涉及数据库版本/迁移。
- 定向 IDB/背景缓存测试通过。聊天图缓存 stalled-download 用例在 I2 和 I1 归档重跑均 1 pass / 0 fail / 1 cancelled（事件循环结束时 Promise 未完成），属于既有未闭合测试风险，不宣称聊天缓存全绿。

## 清单 / 定向 / 构建

- `node app/scripts/gen-survival-bg-manifest.mjs --check` 多次真实输出：`[gen-survival-bg-manifest] OK (31 entries in sync)`。
- 最终定向：P6 营地事件、immersive-segment-runner、special-event-igs-timing、survival-bg-cache、R3 UI、m2-polish 共 **68 tests / 68 pass / 0 fail / 0 cancelled**，见 targeted-final.txt。
- m2-polish 单独：**20/20**。I1 已知 19/20 的 artwork 用例在当前配图整合后通过。
- 加跑 illustration-store-idb 和 tavern-image-cache 的初次定向为 71 tests / 70 pass / 0 fail / 1 cancelled，见 targeted.txt；cancelled 已复现为 I1 既有问题。
- 最终 `npm run build:survival`：`build:survival generated (960 modules, 9892.7 KB minified)`。
- 两次构建均只对本 worktree 的 app/dist 使用 git restore；每次逐项删除 242 个本次构建新生成文件（起始工作树干净），列表分别在 build-generated-files.txt 和 build-final-generated-files.txt。最终 dist 无 diff。主工作树没有被写入。

## 全量与 I1 逐项对比

命令在 app 下：`node --test --test-timeout=90000 tests/*.test.js`。

| 批次 | tests | pass | fail | cancelled |
|---|---:|---:|---:|---:|
| 上游给定 I1 基线 | 1528 | 1468（由总数推算） | 19 | 41 |
| 本轮 I2 全量 | 1521 | 1461 | 18 | 42 |
| 本轮另取 1bd36de4 归档复跑（辅助，非替换上游基线） | 1518 | 1455 | 19 | 44 |

测试总数不是静态用例清单：超时导致文件后续用例未注册，故不能仅比较总数判定覆盖变化。归档复制使用 git archive，在本 worktree 临时子目录运行，未切分支；Windows tar 的中文路径解码造成 loader 中文 JSON 和素材来源.md 缺失，辅助基线中这两类文件级失败不能当作代码回归证据。loader 所需中文 JSON 后续用 git show 精确还原到临时副本，单独跑确认与 I2 相同的 auto-import-file-matches-source 断言失败。

### 非超时失败对照

下列 15 个 testCodeFailure 在 I1 归档和 I2 均出现（中文名称在原始日志有全文）；另有一个共享父级 subtestsFailed，故此表 17 条 testCodeFailure + 1 条父级 = I2 fail 18：

1. camp-engine worker shortage delays build / 6-ability score。
2. combat-tables-behavior：新聊天空表晚于 ready 到达自动补档。
3. combat-tables-behavior：http-503 子测试。
4. combat-tables-behavior：invalid-json 子测试。
5. combat-tables-behavior：数据库暂未加载补档与销毁监听。
6. expedition-combat：end-to-end expedition / enemy encounter / delegated auto-settle。
7. stickers：AC娘浅色深色样式。
8. stickers：论坛配色 classic/麦芽信笺。
9. stream-exit-after-end：P9 启动 3 秒缓冲。
10. survival-m1-realtime-threat-igs：M1-4 tactical-check/building durability。
11. survival-m1-realtime-threat-igs：M1-6 Oil vs Desk separation。
12. survival-opt-r3-prologue：R3-Prologue-4 EMBEDDED_PRESET_BASE64。
13. survival-round4-engine：R4-2.1 overworkWarned。
14. survival-round4-engine：R4-2.3 rest 10 != 16。
15. survival-threat-combat-settlement：createCampPanel modal queue / dedup。

其余两个 I2 非超时失败：

- loader-version auto-import-file-matches-source：I1 归档还原中文文件后单跑 **4 pass / 1 fail**，确认既有。
- survival-memory-recall 性能门限：并发全量实际 75.02ms，随后和 stickers 复跑共 47 tests / 45 pass / 2 fail，两个失败仅 stickers，memory-recall 全部通过；属于负载敏感波动，不能证明稳定性能。

I1 artwork 用例原失败、I2 通过；I1 素材来源文件失败是归档中文路径问题，当前单跑素材校验通过。**结论：未发现本轮新增的稳定非超时功能失败；全量仍不是全绿，并发性能失败与未闭合超时必须保留。** 原始上游 1528/19/41 只有数字没有逐条日志，逐条证据来自本轮 I1 归档重放，不能伪称获得了原始 I1 失败清单。

### 并发超时文件单独重跑

| 文件 | 单跑结果 |
|---|---|
| expedition-events-chronicles | 5/5 pass，约 31.4s |
| special-event-igs-timing | 3/3 pass，约 33.2s |
| survival-s2-vn-kitbash | 6/6 pass，约 27.8s |
| survival-prologue-unlock | 90s 仍超时，0 pass / 0 fail / 1 cancelled |
| survival-balance-30d | 180s 仍超时，2 pass / 0 fail / 1 cancelled |

后两者也出现在本轮 I1 辅助基线超时文件中，不属于已证明的新回归。

## 截图（真实 Edge CDP，最多两次）

输出 `app/preview/shots/p6-art/`：

- 01-outcome-camp-general.png
- 02-outcome-cold-snap.png
- 03-outcome-raid-clash.png
- 04-outcome-stranger-visitor.png
- 05-outcome-acid-rain.png
- 06-hud-outcome-modal.png
- 07-expedition-dest-cold-bunker.png

优先检查并启动了已有 record-pages-preview.mjs，但其页面针对记录 UI，不含所需营地场景；停止服务后收尾。旧 TEMP 脚本未直接修改：复制到本 worktree 的验证脚本，依据源码修正 primaryMode 与过期 tab 选择器后第一次实际尝试失败，原文 `Error: Expedition page did not render reg_r2_cold_bunker card`。再读 getAvailableDestinations 确认读 regions.discovered 数组，修正预览 fixture 后第二次成功；未进行第三次。

截图内容来自生产 createCampPanel/createSurvivalIgsHud 渲染的 HTML/CSS，使用合成营地状态，JSDOM 提取后由真实 Edge 渲染并 captureScreenshot；不是完整酒馆端到端截图。未手工绘制或覆盖图片。7 张图片均浏览器解码为 1280x720；目的地实际 src 是 bg-cold-night-shelter.webp、objectPosition 56% 54%，寒潮 src 为 outcome-cold-snap.webp、50% 75%。

寒潮营地标题背景 max luminance 0.04，白字最差对比 11.67:1；按实际 rgb(237,242,249) 重新计算最差约 **10.37:1**。HUD 也记录了亮度及标题颜色。该证据为区域背景采样，不替代人工视觉验收。无外部请求、无 JS console error；仅有无关 favicon.ico 404。

## 清理 / 边界 / 未闭合风险

- 开始与删除前两次确认 app/node_modules 为 Junction/ReparsePoint，目标为主工作树依赖目录；使用 `cmd /c rmdir <整合 app/node_modules>`，无 /s。
- 删除后整合 junction 不存在；主工作树 node_modules 仍为真实 Directory，esbuild/package.json 与 jsdom/package.json 都存在，顶层 10 项。没有写主工作树任何文件。
- 辅助 I1 归档的自建 junction 先确认后同样用 rmdir 删除，再删除本轮临时归档/副本；保留证据到本目录。旧 TEMP 脚本和前任 TEMP 日志未删。
- `git diff --check` 通过（只有 Git 的 LF→CRLF 提示，不是 whitespace error）；app/dist diff 为空。最终 staged diff 另在提交前校验。
- 日志另存 UTF-8 txt；提交证据仅清理日志行尾空白，不改变错误/数值内容。
- 遗留：既有功能失败、loader 不同步、性能门限负载敏感、prologue 与 balance 超时、缓存 stalled Promise；截图是 fixture 预览非酒馆真实会话。不能把本次集成验收当作生产全量无故障保证。
- 建议下一步：Manager 可接纳本轮范围内最小修复；单独建任务处理遗留测试/超时根因，并在真实酒馆执行人工视觉及取消/存储验证后决定发布。
