// 生存版设置器页面模板：覆盖 6 个保留分页（对话皮肤 / 打字机、数值、战斗、营地、立绘、副 API）。

const READER_DIALOG_TEMPLATE = `
<div class="igs-settings-grid" data-reader-pane="dialog">
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">对话皮肤{{resetReaderDialogStyle}}</div>
    {{dialogSkinField}}
    {{gradientVeilFields}}
    <div class="igs-settings-row igs-switch-stack igs-dialog-style-options">{{statusLineToggle}}</div>
    <div class="igs-source-filter-grid">{{resumePromptField}}</div>
  </div>
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">打字机与播放速度</div>
    <div class="igs-source-filter-grid">{{playbackSpeed}}</div>
    <div class="igs-settings-row">{{typewriterToggle}}</div>
    <div class="igs-settings-sub">{{typewriterControls}}</div>
  </div>
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">尺寸{{resetReaderDialogSize}}</div>
    <div class="igs-source-filter-grid">
      {{dialogWidthField}}
      {{classicDialogWidthPercentField}}
      {{skinDialogScaleField}}
      {{dialogHeightField}}
      {{dialogAutoHeightField}}
      {{inputScaleField}}
    </div>
  </div>
  <div class="igs-source-filter igs-perf-group">
    <details data-advanced="dialog-glass"{{advancedDialogGlassOpen}}>
      <summary><b>面板透明度</b><span class="igs-perf-brief">{{glassScopeNote}}</span></summary>
      <div class="igs-perf-group-body">
        <div class="igs-source-filter-grid">
          {{glassOpacityField}}
          {{dialogBgOpacityField}}
          {{dialogBgField}}
        </div>
        <div class="igs-settings-row">{{backdropFilterToggle}}{{resetReaderDialogBackground}}</div>
      </div>
    </details>
  </div>
</div>
`.trim();

const READER_TEXT_TEMPLATE = `
<div class="igs-settings-grid" data-reader-pane="text">
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">排版{{resetReaderTextLayout}}</div>
    <div class="igs-source-filter-grid">
      {{fontSizeField}}
      {{dialogFontWeightField}}
    </div>
    <div class="igs-settings-row">{{dialogTextEffectToggle}}</div>
    {{dialogTextEffectOptions}}
  </div>
</div>
`.trim();

const STATS_TEMPLATE = `
<div class="igs-settings-grid" data-settings-pane="stats">
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">数值系统</div>
    <div class="igs-settings-row">{{statsToggle}}</div>
  </div>
  <div class="igs-settings-sub igs-settings-full"{{statsHidden}}>
    <div class="igs-source-filter igs-stats-hero-section">
      <div class="igs-source-filter-title">我的角色</div>
      <div class="igs-source-filter-note" data-result="stats-chat"{{statsChatNoteHidden}}>{{statsChatNote}}</div>
      <div class="igs-settings-row"{{statsStartHidden}}>
        <button class="igs-settings-action" data-action="stats-chat-enable" type="button">快速开始</button>
        <button class="igs-settings-action" data-action="stats-build-mode:manual" type="button">自己建卡</button>
      </div>
      <div class="igs-settings-row"{{statsBlockedDiagHidden}}>
        <button class="igs-settings-action" data-action="stats-storage-report" type="button">复制数值诊断</button>
      </div>
      <div{{statsMainBuildHidden}}>{{statsMainBuildFields}}</div>
      <div class="igs-settings-section"{{statsHeroHidden}}>
        {{statsHeroCard}}
        {{statsHeroTail}}
        {{statsHeroMore}}
        {{statsHeroActions}}
      </div>
    </div>
  </div>
</div>
`.trim();

const STATS_NPC_TEMPLATE = `
<div class="igs-settings-grid" data-settings-pane="stats-npc">
  <div class="igs-source-filter-note"{{statsOffNoteHidden}}>未启用数值系统，可在「我的角色」页开启。</div>
  <div class="igs-settings-sub igs-settings-full"{{statsHidden}}>
    <div class="igs-source-filter">
      <div class="igs-source-filter-title">其他角色（本聊天）</div>
      {{statsPeopleFields}}
    </div>
  </div>
</div>
`.trim();

const STATS_CODEX_TEMPLATE = `
<div class="igs-settings-grid" data-settings-pane="stats-codex">
  <div class="igs-source-filter-note"{{statsOffNoteHidden}}>未启用数值系统，可在「我的角色」页开启。</div>
  <div class="igs-settings-sub igs-settings-full"{{statsHidden}}>
    <div class="igs-source-filter">
      <div class="igs-source-filter-title">特质图鉴</div>
      {{statsCodexFields}}
    </div>
  </div>
</div>
`.trim();

const STATS_SET_TEMPLATE = `
<div class="igs-settings-grid" data-settings-pane="stats-set">
  <div class="igs-source-filter-note"{{statsOffNoteHidden}}>未启用数值系统，可在「我的角色」页开启。</div>
  <div class="igs-settings-sub igs-settings-full"{{statsHidden}}>
    <div class="igs-source-filter">
      <div class="igs-source-filter-title">玩法</div>
      <div class="igs-source-filter-grid">{{diceFeelField}}{{storyCheckField}}</div>
      <div class="igs-settings-section">{{autoSkillField}}{{optionChanceField}}{{checkFxField}}{{heroFeelingsField}}{{heroNotePromptField}}</div>
      <div class="igs-source-filter-grid">{{favorModeField}}{{healModeField}}</div>
    </div>
    <div class="igs-source-filter">
      <div class="igs-source-filter-title">状态栏</div>
      <div class="igs-settings-section">{{barsFields}}</div>
      <div class="igs-source-filter-grid">{{hudLabelField}}</div>
      <div class="igs-settings-section">{{npcBarsField}}{{hudFameField}}</div>
    </div>
    <div class="igs-source-filter">
      <div class="igs-source-filter-title">登记与补全</div>
      <div class="igs-source-filter-grid">{{registerField}}{{backfillField}}{{sheetGenField}}{{traitReviewField}}</div>
      <div class="igs-stats-hero-actions">
        <button class="igs-settings-action" data-action="stats-op:relation-import" type="button">导入表格角色</button>
        <button class="igs-settings-action" data-action="stats-op:relation-fill" type="button">补全初始关系</button>
        <button class="igs-settings-action" data-action="stats-op:fill-all" type="button">补全角色数值</button>
        <button class="igs-settings-action" data-action="stats-op:trait-fill" type="button">补全角色特质</button>
      </div>
    </div>
    <details class="igs-settings-sub igs-settings-advanced" data-advanced="stats-more"{{statsMoreOpen}}>
      <summary>高级</summary>
      <div class="igs-source-filter">{{statsPromptFields}}</div>
      <div class="igs-source-filter"{{statsBuildAdvancedHidden}}>
        <div class="igs-source-filter-title">建档方式</div>
        {{statsBuildModeField}}{{statsBuildFields}}
      </div>
      <div class="igs-source-filter">
        <div class="igs-source-filter-title">存档与记录</div>
        {{statsArchiveFields}}
      </div>
    </details>
  </div>
</div>
`.trim();

const COMBAT_TEMPLATE = `
<div class="igs-settings-grid" data-settings-pane="combat">
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">战斗</div>
    <div class="igs-settings-row">{{battleModeField}}</div>
    <div class="igs-source-filter-note"{{battleOffNoteHidden}}>战斗不触发演出与面板。</div>
    <div class="igs-source-filter-grid"{{battleCardHidden}}>{{combatFields}}</div>
  </div>
  <div class="igs-settings-sub igs-settings-full"{{battleStoryHidden}}>
    <div class="igs-source-filter">
      <div class="igs-settings-section">{{battleStoryFields}}</div>
    </div>
  </div>
  <div class="igs-source-filter"{{battleCardHidden}}>
    <div class="igs-source-filter-title">节奏</div>
    <div class="igs-source-filter-grid">{{combatPaceFields}}</div>
  </div>
  <div class="igs-source-filter"{{battleCardHidden}}>
    <div class="igs-source-filter-title">规则</div>
    <div class="igs-source-filter-grid">{{combatRuleFields}}</div>
    {{combatRuleSwitches}}
  </div>
  <div class="igs-source-filter"{{battleCardHidden}}>
    <div class="igs-source-filter-title">台词与敌人</div>
    <div class="igs-source-filter-grid">{{combatLineSwitches}}</div>
    {{combatAtlasField}}
    {{combatEnemySpritesField}}
    <details class="igs-settings-sub igs-settings-advanced" data-advanced="combat-more"{{combatMoreOpen}}>
      <summary>高级</summary>
      {{combatRulePromptField}}
    </details>
  </div>
</div>
`.trim();

const SURVIVAL_CAMP_TEMPLATE = `
<div class="igs-settings-grid" data-settings-pane="camp" data-survival-pane="camp">
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">营地</div>
    <div class="igs-source-filter-note">{{campStatusNote}}</div>
  </div>
</div>
`.trim();

const SURVIVAL_SPRITE_TEMPLATE = `
<div class="igs-settings-grid" data-settings-pane="sprite" data-survival-pane="sprite">
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">立绘显示</div>
    <div class="igs-source-filter-grid">
      {{spriteDefaultScaleField}}
      {{spriteDisplayScaleField}}
    </div>
  </div>
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">拼装立绘套件</div>
    <div class="igs-source-filter-note">{{spriteKitNote}}</div>
  </div>
</div>
`.trim();

const SURVIVAL_API_TEMPLATE = `
<div class="igs-settings-grid" data-settings-pane="secondary-api" data-survival-pane="secondary-api">
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">副 API（数据库预设）</div>
    <div class="igs-source-filter-grid">
      {{survivalSecondaryPresetField}}
    </div>
    <div class="igs-source-filter-note">{{survivalApiNote}}</div>
  </div>
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">副 API 请求日志</div>
    <div class="igs-image-log-list" data-survival-llm-log>{{survivalLlmLogList}}</div>
  </div>
</div>
`.trim();

export const RULES_TEMPLATE = '';
export const WARDROBE_TEMPLATE = '';
export const EVENTCG_TEMPLATE = '';
export const SCENE_HEAD_TEMPLATE = '';
export const PARSE_TEMPLATE = `
<div class="igs-settings-grid" data-settings-pane="parse">
  <div class="igs-source-filter">
    <div class="igs-source-filter-title">标签过滤与自定义排除{{resetBasicSourceFilter}}</div>
    <div class="igs-settings-row igs-filter-toggle-row">{{filterToggle}}</div>
    <div class="igs-settings-sub"{{filterHidden}}>
      <div class="igs-source-filter-note">每行填写一个要从正文剔除的自定义标签名（如 think_nya、nya_plan、Status_block，无需写尖括号）；支持换行或逗号分隔。</div>
      <div class="igs-source-filter-grid">
        {{textExcludeField}}
        {{textIncludeField}}
      </div>
      <div class="igs-settings-section">{{filterOptionToggles}}</div>
    </div>
  </div>
</div>
`.trim();
export const BACKUP_TEMPLATE = '';

const PAGE_TEMPLATES = Object.freeze({
    style: READER_DIALOG_TEMPLATE,
    text: READER_TEXT_TEMPLATE,
    parse: PARSE_TEMPLATE,
    stats: STATS_TEMPLATE,
    'stats-npc': STATS_NPC_TEMPLATE,
    'stats-codex': STATS_CODEX_TEMPLATE,
    'stats-set': STATS_SET_TEMPLATE,
    combat: COMBAT_TEMPLATE,
    camp: SURVIVAL_CAMP_TEMPLATE,
    sprite: SURVIVAL_SPRITE_TEMPLATE,
    'secondary-api': SURVIVAL_API_TEMPLATE,
});

export function getPageTemplate(page) {
    return PAGE_TEMPLATES[String(page || '').trim()] || '';
}
