export function normalizeSpriteGender(raw) {
    if (typeof raw !== 'string') return null;
    const value = raw.trim().toLowerCase();
    if (['masc', 'male', 'm', '男', '男性'].includes(value)) return 'masc';
    if (['fem', 'female', 'f', '女', '女性'].includes(value)) return 'fem';
    return null;
}

export function survivalGenderLabel(person) {
    const gender = normalizeSpriteGender(person?.gender) || normalizeSpriteGender(person?.recipe?.gender);
    if (gender === 'masc') return '男';
    if (gender === 'fem') return '女';
    return '';
}

// 仅用于提示词展示；姓名键、标签、召回参与人仍使用原名。
export function npcPromptName(person) {
    const name = person.name || person.id;
    const gender = person.id !== 'lead' && survivalGenderLabel(person);
    return gender ? `${name}（${gender}）` : name;
}
