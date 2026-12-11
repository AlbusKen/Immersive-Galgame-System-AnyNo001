# P6 整合验收摘要

- taskId：FX6（保留 HY 历史验收）；工作树 `igs-wt-integ`，分支 `zl/p6-integration`；FX6 起始 HEAD `cdf60ed5`。
- 状态：FX5/FX6 已闭合 triggered 结案阻断，当前定向全绿；HY 历史全量非全绿，不能据此宣称全量通过。
- 范围：FX6 仅改结案入口、移除重复 targetId 解析、补强/精简现有测试及本报告；不全量、不构建、不升版本、不 push。

## M1 问题与修复

| 项目 | 问题与当前实现 | 修复提交 |
|---|---|---|
| B1 | 强制结案先持久化 resolved，再释放运行器锁，避免晚到结果再次结算 | `09e29821` |
| B2 | 兼容旧沉浸事件存储；新键写入、读回验证后才标记来源，保留恢复证据 | `e3bcda80` |
| B3 | 明确 archetype/kind 优先于标题关键词；visit/npc_visit/companion 类提前走通用图，收窄寒潮关键词 | `bea66e7b` |
| S1 | 配额失败后独立事务有界 LRU 驱逐，仅重试写入一次；不驱逐当前使用条目 | `77e5f7f5` |
| E1 | 正文结案与操作共享终态判定；保留先到终态并输出诊断，拒绝标签不生成兜底结案纪要 | `88bab286` |

HY 合并时，B3、S1 分别通过 `4a1f830f`、`aa33e853` 无冲突合并；HY 未手工修改运行时代码或测试。
FX5 `cdf60ed5` 恢复 triggered→resolved；FX6 为本报告所在提交（`HEAD`，提交主题 `fix(survival): close legacy triggered conclusions and trim M2 tests`）。

## 已确认的设计决定

用户选择 A：结案标签被拒绝时，同段正文的独立 `res/morale/favor` 标签仍照常结算。
这些数值标签不带 eventId、不归属具体事件；保持原日志数值可避免旧存档数值回滚。
`survival-event-terminal-replay.test.js` 已覆盖独立收益保留；此项是已确认决定，不再列为未闭合风险。

## FX6 当前定向验证

- app 下各执行一次，未运行全量或构建；测试输出仅留工具会话，未写 worktree 日志。
- `node --test tests/survival-camp-event-p6.test.js tests/survival-event-terminal-replay.test.js tests/survival-m2-polish.test.js`：154 tests / 154 pass / 0 fail / 0 cancelled（41.0s）。
- `node --test --test-timeout=120000 tests/expedition-events-chronicles.test.js`：5 / 5 / 0 / 0（33.4s）。
- 旧档 outcome-ready + 关联事件已 event-trigger：迁移至 VIEWING/pendingResolution 后，真实「结束」按钮成功结案、解锁；重复操作仅一条结案 op，既有士气不重复结算。
- triggered 用例补非零废铁成本及同回合 input event-resolve + 正文结案标签；断言成本、收益只结算一次；其他终态、event-ignore 和独立数值标签契约不变。
- m2-polish：144→120 tests（含子用例，按源码展开计数；当前 120 全通过），顶层 24→23；同伴矩阵 24→6，合并重复 reviewer cases；明确分类、关键词兜底、寒潮正反例保留。
- 运行时仅 `bootstrap-survival.js` +2/-3，净减 1 行；内层接收 targetId，运行器状态校验保留。
- 依赖用 `mklink /J` 临时连接主工作树 app/node_modules；确认 Junction 后用 `cmd /c rmdir`（无 /s）移除；`git diff --check` 通过。

## HY 历史验证（FX5 之前，数据原样保留，以下不是 FX6 重跑结果）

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

HY 当时新增稳定失败为 `expedition-events-chronicles.test.js:526`（期望 resolved、实际 triggered）；该历史记录不代表当前状态。
FX5 `cdf60ed5` 已恢复底层 triggered→resolved，FX6 同步 bootstrap 结案准入；当前该文件 5/5 pass，旧档组合测试也通过。
memory-recall 的历史补跑通过不证明并发性能稳定；未重跑 HY 全量。

## HY 历史截图与仓库卫生（FX6 未执行以下构建、归档或截图操作）

- 截图沿用 I2 的合成 fixture 预览：生产 createCampPanel/createSurvivalIgsHud HTML/CSS，经 JSDOM 提取、真实 Edge 渲染；不是酒馆真实会话端到端验证。本轮未重拍。
- 仓库只保留 `02-outcome-cold-snap.png`、`06-hud-outcome-modal.png`、`07-expedition-dest-cold-bunker.png`。
- 01/03/04/05 四图复制至仓库外 `../igs-art-staging/outcome-v1/preview-shots/`，4/4 源目标大小及 SHA-256 一致后才删除源文件；字节数依次为 260274、272140、248214、263839。
- 原截图目录处于 sparse checkout，先从当前 HEAD 精确导出物化，再复制核验；未切换分支。
- `docs/verification/p6-i2/` 删除 18 个 txt 和 art-shots.mjs，仅保留本摘要；10 个 FX1/FX4 TAP 验证日志按清单删除。
- 构建后只 `git restore app/dist`；逐项确认并删除 242 个新增未跟踪构建产物，dist 无 diff；主工作树 app/dist 未触碰。
- I2 原报告、原始全量日志、本轮命令日志、失败逐项比对 JSON、移动校验和删除清单保存在仓库外 `../igs-art-staging/outcome-v1/hy-verification/`。
- 整合与基线归档的依赖 junction 均已确认类型后用 `cmd /c rmdir`（无 /s）移除；主工作树依赖仍为真实目录，esbuild/jsdom 存在；diff 与 staged diff 空白检查通过。

## 未闭合风险与下一步

- triggered→resolved 及旧档结案阻断已闭合；其余 I2/HY 既有失败未在 FX6 修复或复验。
- 缓存跨标签页并发缺少实测；真实浏览器配额未实测，单实例 mock 测试不能替代。
- HY 中 prologue 并发 90s 超时但单跑通过；balance 单跑 180s 仍超时；并发资源压力与性能门限波动未闭合。
- 聊天缓存 stalled Promise 仍复现 cancelled，不能宣称聊天缓存全绿。
- 未进行真实酒馆端到端与人工视觉验收；建议独立追踪既有失败及真实浏览器配额/跨标签页/取消恢复验证；本轮不合并 survival/main。
