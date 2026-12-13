export const SURVIVAL_FORMAT_INPUT_PROMPT = Object.freeze({
    id: 'igs-survival-format-input',
    position: 'input',
    content: `必须严格遵守 IGS 规则，优先级高于其他任何人称和格式要求。
全文用第三人称叙述，不得用第一或第二人称写主角。
每回合开头独占一行输出一次 [igs-scene:场景名|时间|天气]，切换场景时再输出一次。
每个角色的台词独占一行写成 [igs-char:角色全名|表情|对白]，心里话写成 [igs-thought:角色全名|表情|内容]。`,
});
