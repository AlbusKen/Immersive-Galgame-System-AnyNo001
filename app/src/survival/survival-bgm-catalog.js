// 原文件名和曲页署名随曲目保留。生存构建只复制此清单，不加载普通版曲库。
function track(name, url) {
    const file = url.slice(url.lastIndexOf('/') + 1);
    const id = file.slice('maoudamashii-bgm_'.length, -4);
    return Object.freeze({ id, name, file, url, credit: '魔王魂', source: `https://maou.audio/bgm_${id}/` });
}

const tracks = [
    track('Sky of a different world', new URL('../../assets/bgm/maoudamashii-bgm_acoustic31.mp3', import.meta.url).href),
    track('宿命のシナリオ', new URL('../../assets/bgm/maoudamashii-bgm_piano36.mp3', import.meta.url).href),
    track('钢琴18', new URL('../../assets/bgm/maoudamashii-bgm_piano18.mp3', import.meta.url).href),
    track('Last daily sound', new URL('../../assets/bgm/maoudamashii-bgm_acoustic52.mp3', import.meta.url).href),
    track('end of the day', new URL('../../assets/bgm/maoudamashii-bgm_piano29.mp3', import.meta.url).href),
    track('堕とされた楽園', new URL('../../assets/bgm/maoudamashii-bgm_orchestra18.mp3', import.meta.url).href),
    track('夕闇に沈む街', new URL('../../assets/bgm/maoudamashii-bgm_acoustic33.mp3', import.meta.url).href),
    track('闇に眠る場所', new URL('../../assets/bgm/maoudamashii-bgm_fantasy09.mp3', import.meta.url).href),
    track('ミステリアス・ドール', new URL('../../assets/bgm/maoudamashii-bgm_acoustic24.mp3', import.meta.url).href),
    track('crisis', new URL('../../assets/bgm/maoudamashii-bgm_orchestra24.mp3', import.meta.url).href),
    track('駆け抜ける戦場の嵐', new URL('../../assets/bgm/maoudamashii-bgm_fantasy15.mp3', import.meta.url).href),
    track('To tomorrow', new URL('../../assets/bgm/maoudamashii-bgm_piano31.mp3', import.meta.url).href),
    track('帰路へ', new URL('../../assets/bgm/maoudamashii-bgm_healing13.mp3', import.meta.url).href),
    track('雨のように', new URL('../../assets/bgm/maoudamashii-bgm_healing12.mp3', import.meta.url).href),
];
const byId = new Map(tracks.map(t => [t.id, t]));
export const SURVIVAL_BGM_FILES = Object.freeze(tracks.map(t => t.file));

function scene(name, ...ids) {
    return Object.freeze({ name, tracks: Object.freeze(ids.map(id => byId.get(id))) });
}

export const SURVIVAL_BGM_SCENES = Object.freeze({
    welcome: scene('荒原初见', 'acoustic31', 'acoustic33'),
    creator: scene('幸存者档案', 'piano36', 'piano18'),
    camp_day: scene('白昼据点', 'piano18', 'healing13'),
    camp_night: scene('寒夜据点', 'acoustic52', 'piano29'),
    crisis: scene('据点危机', 'orchestra18', 'piano36'),
    expedition: scene('外出探索', 'acoustic33', 'acoustic24'),
    spire: scene('深层废墟', 'fantasy09', 'acoustic24'),
    combat: scene('交火', 'orchestra24', 'fantasy15'),
    gameover: scene('求生终结', 'piano29', 'piano31'),
    story: scene('旅途', 'healing13', 'piano31', 'healing12', 'acoustic24'),
});

export function resolveSurvivalBgmTrack(sceneKey, { skip, currentId, weather, mood, location, time } = {}) {
    const pool = SURVIVAL_BGM_SCENES[sceneKey]?.tracks;
    if (!pool) return null;
    if (skip) return pool[(pool.findIndex(t => t.id === currentId) + 1) % pool.length];
    if (sceneKey === 'story') {
        if (/悬疑|紧张|恐惧|诡异|tense|eerie|废墟|地下|遗迹/i.test(`${mood} ${location}`)) return byId.get('acoustic24');
        if (/雨|雷|rain|storm/i.test(weather)) return byId.get('healing12');
        if (/悲|难过|哀|伤心|sad|夜|night/i.test(`${mood} ${time}`)) return byId.get('piano31');
    }
    return pool[0];
}
