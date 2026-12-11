# P6 整合验收摘要

- taskId：HY；工作树 `igs-wt-integ`，分支 `zl/p6-integration`，起始 HEAD `88bab286`。
- 状态：合并、定向和构建完成；全量非全绿，单跑发现 1 项新增稳定测试失败，暂不建议直接合入 survival/main。
- 范围：保留前序 outcome-art、寒冷地堡目的地图与背景缓存整合；本轮合并 B3/S1，并清理验收日志及冗余截图；不升版本、不 push。

## M1 问题与修复

| 项目 | 问题与当前实现 | 修复提交 |
|---|---|---|
| B1 | 强制结案先持久化 resolved，再释放运行器锁，避免晚到结果再次结算 | `09e29821` |
| B2 | 兼容旧沉浸事件存储；新键写入、读回验证后才标记来源，保留恢复证据 | `e3bcda80` |
| B3 | 明确 archetype/kind 优先于标题关键词；visit/npc_visit/companion 类提前走通用图，收窄寒潮关键词 | `bea66e7b` |
| S1 | 配额失败后独立事务有界 LRU 驱逐，仅重试写入一次；不驱逐当前使用条目 | `77e5f7f5` |
| E1 | 正文结案与操作共享终态判定；保留先到终态并输出诊断，拒绝标签不生成兜底结案纪要 | `88bab286` |

B3、S1 分别通过 `4a1f830f`、`aa33e853` 无冲突合并；未手工修改运行时代码或测试。
E1 的 triggered 终态定义与一个既有测试存在新增冲突，详见下文；不能只凭新增定向用例通过宣称无回归。

## 已确认的设计决定

用户选择 A：结案标签被拒绝时，同段正文的独立 `res/morale/favor` 标签仍照常结算。
这些数值标签不带 eventId、不归属具体事件；保持原日志数值可避免旧存档数值回滚。
`survival-event-terminal-replay.test.js` 已覆盖独立收益保留；此项是已确认决定，不再列为未闭合风险。

## 最终验证

| 检查 | tests | pass | fail | cancelled |
|---|---:|---:|---:|---:|
| 本轮定向 10 文件 | 250 | 250 | 0 | 0 |
| I2 全量基线 | 1521 | 1461 | 18 | 42 |
| HY 全量 | 1684 | 1620 | 18 | 46 |
| memory-recall / tavern-image-cache 补跑 | 20 | 19 | 0 | 1 |

- 定向覆盖：survival-camp-event-p6、immersive-segment-runner、immersive-segment-migration、special-event-igs-timing、survival-bg-cache、survival-opt-r3-ui、survival-m2-polish、survival-event-terminal-replay、survival-opt-m3m4、illustration-store-idb。
- 清单：`node app/scripts/gen-survival-bg-manifest.mjs --check` 通过，31 entries in sync。
- 构建：`npm run build:survival` 通过，960 modules / 9902.1 KB minified。
- 全量命令：在 app 下 `node --test --test-timeout=90000 tests/*.test.js`；总数会受新增用例及超时文件未注册用例影响，不能仅看总数判断覆盖变化。
- HY 全量的 17 个 testCodeFailure + 1 个 subtestsFailed，与已存档 I2 原始日志按测试名称和类型逐项一致，未增加全量可见非超时失败。
- 既有失败：camp-engine 缺工/六维；combat-tables-behavior 新聊天补档、http-503/invalid-json、失败父级、数据库加载监听；expedition-combat；loader 自动导入同步；stickers 两项；stream-exit P9；M1-4/M1-6；memory-recall 30ms 门限；R3-Prologue-4；R4-2.1/2.3；threat-combat-settlement 弹窗队列。
- `http-503` 是测试中的模拟失败名称，不是本轮遭遇真实 HTTP 错误；没有外部 HTTP 重试。

### 并发超时文件逐个重跑

| 文件 | 单跑 tests / pass / fail / cancelled |
|---|---|
| expedition-events-chronicles | 5 / 4 / 1 / 0 |
| special-event-igs-timing | 3 / 3 / 0 / 0 |
| stats-wallet | 58 / 58 / 0 / 0 |
| survival-camp-event-p6 | 20 / 20 / 0 / 0 |
| survival-reader | 4 / 4 / 0 / 0 |
| survival-s2-vn-kitbash | 6 / 6 / 0 / 0 |
| survival-prologue-unlock | 5 / 5 / 0 / 0，90s 限时下约 62.2s 完成 |
| survival-balance-30d | 3 / 2 / 0 / 1，180s 仍超时，与 I2 单跑一致 |

**新增稳定测试失败 1 项**：`expedition-events-chronicles.test.js:526` 的 daily special map events，期望 resolved、实际 triggered。
整文件与聚焦用例均复现；FX4 前 `e3bcda80` 只读归档的同一聚焦用例 1/1 pass，当前 0/1 pass，I2 曾整文件 5/5 pass。
依据 `camp-events.js:1044-1047,1827`，`88bab286` 把 triggered 当作不可再结算终态，拒绝 event-trigger 后的正文结案；需确认运行时契约还是测试预期应调整，HY 未擅改。
因此结论不是“无新增失败”；全量并发超时掩盖的该项必须先裁决。memory-recall 补跑通过，但不证明并发性能稳定。

## 截图与仓库卫生

- 截图沿用 I2 的合成 fixture 预览：生产 createCampPanel/createSurvivalIgsHud HTML/CSS，经 JSDOM 提取、真实 Edge 渲染；不是酒馆真实会话端到端验证。本轮未重拍。
- 仓库只保留 `02-outcome-cold-snap.png`、`06-hud-outcome-modal.png`、`07-expedition-dest-cold-bunker.png`。
- 01/03/04/05 四图复制至仓库外 `../igs-art-staging/outcome-v1/preview-shots/`，4/4 源目标大小及 SHA-256 一致后才删除源文件；字节数依次为 260274、272140、248214、263839。
- 原截图目录处于 sparse checkout，先从当前 HEAD 精确导出物化，再复制核验；未切换分支。
- `docs/verification/p6-i2/` 删除 18 个 txt 和 art-shots.mjs，仅保留本摘要；10 个 FX1/FX4 TAP 验证日志按清单删除。
- 构建后只 `git restore app/dist`；逐项确认并删除 242 个新增未跟踪构建产物，dist 无 diff；主工作树 app/dist 未触碰。
- I2 原报告、原始全量日志、本轮命令日志、失败逐项比对 JSON、移动校验和删除清单保存在仓库外 `../igs-art-staging/outcome-v1/hy-verification/`。
- 整合与基线归档的依赖 junction 均已确认类型后用 `cmd /c rmdir`（无 /s）移除；主工作树依赖仍为真实目录，esbuild/jsdom 存在；diff 与 staged diff 空白检查通过。

## 未闭合风险与下一步

- 新增 triggered→resolved 测试契约冲突尚未裁决；其余 I2 既有失败仍未修复。
- 缓存跨标签页并发缺少实测；真实浏览器配额未实测，单实例 mock 测试不能替代。
- prologue 并发 90s 超时但本轮单跑通过；balance 单跑 180s 仍超时；并发资源压力与性能门限波动未闭合。
- 聊天缓存 stalled Promise 仍复现 cancelled，不能宣称聊天缓存全绿。
- 未进行真实酒馆端到端与人工视觉验收。建议先处理新增测试冲突，再独立追踪既有失败及真实浏览器配额/跨标签页/取消恢复验证；本轮不合并 survival/main。
