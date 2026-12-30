// 保留静态 URL 供生存构建改写；曲页按原作 ISRC 关联，不依赖本地化标题。
function track(name, isrc, url) {
    const file = url.slice(url.lastIndexOf('/') + 1);
    const id = file.slice('incompetech-'.length, -4);
    const source = `https://incompetech.com/music/royalty-free/index.html?isrc=${isrc}`;
    return Object.freeze({ id, name, file, url, credit: 'Kevin MacLeod (CC-BY 4.0)', source });
}

const tracks = [
    track('荒原孤寂 · Peaceful Desolation', 'USUAN1200017', new URL('../../assets/bgm/incompetech-peaceful-desolation.mp3', import.meta.url).href),
    track('灰烬纪元 · Dark Times', 'USUAN1100747', new URL('../../assets/bgm/incompetech-dark-times.mp3', import.meta.url).href),
    track('残档 · The Reveal', 'USUAN1100047', new URL('../../assets/bgm/incompetech-the-reveal.mp3', import.meta.url).href),
    track('旧日三重奏 · Trio', 'USUAN1100033', new URL('../../assets/bgm/incompetech-trio-for-piano-cello-and-clarinet.mp3', import.meta.url).href),
    track('荒原风息 · Windswept', 'USUAN1100757', new URL('../../assets/bgm/incompetech-windswept.mp3', import.meta.url).href),
    track('寒夜余烬 · Heartbreaking', 'USUAN1100208', new URL('../../assets/bgm/incompetech-heartbreaking.mp3', import.meta.url).href),
    track('守夜潜流 · Measured Paces', 'USUAN1100164', new URL('../../assets/bgm/incompetech-measured-paces.mp3', import.meta.url).href),
    track('铁锈警报 · Industrial Cinematic', 'USUAN1600047', new URL('../../assets/bgm/incompetech-industrial-cinematic.mp3', import.meta.url).href),
    track('寒潮压境 · Oppressive Gloom', 'USUAN1100885', new URL('../../assets/bgm/incompetech-oppressive-gloom.mp3', import.meta.url).href),
    track('废墟回声 · The Call', 'USUAN1100667', new URL('../../assets/bgm/incompetech-ghostpocalypse-2-the-call.mp3', import.meta.url).href),
    track('冷雾荒原 · Dark Fog', 'USUAN1300031', new URL('../../assets/bgm/incompetech-dark-fog.mp3', import.meta.url).href),
    track('地下掩体 · Antechamber', 'USUAN1700038', new URL('../../assets/bgm/incompetech-shadowlands-5-antechamber.mp3', import.meta.url).href),
    track('夜袭交火 · Darkling', 'USUAN1700050', new URL('../../assets/bgm/incompetech-darkling.mp3', import.meta.url).href),
    track('焦土死斗 · Volatile Reaction', 'USUAN1400039', new URL('../../assets/bgm/incompetech-volatile-reaction.mp3', import.meta.url).href),
];
const byId = new Map(tracks.map(t => [t.id, t]));
export const SURVIVAL_BGM_FILES = Object.freeze(tracks.map(t => t.file));

function scene(name, ...ids) {
    return Object.freeze({ name, tracks: Object.freeze(ids.map(id => byId.get(id))) });
}

export const SURVIVAL_BGM_SCENES = Object.freeze({
    welcome: scene('荒原初见', 'peaceful-desolation', 'dark-times'),
    creator: scene('幸存者档案', 'the-reveal', 'trio-for-piano-cello-and-clarinet'),
    camp_day: scene('白昼据点', 'windswept', 'trio-for-piano-cello-and-clarinet'),
    camp_night: scene('寒夜据点', 'heartbreaking', 'measured-paces'),
    crisis: scene('据点危机', 'industrial-cinematic', 'oppressive-gloom'),
    expedition: scene('外出探索', 'ghostpocalypse-2-the-call', 'dark-fog'),
    spire: scene('深层废墟', 'shadowlands-5-antechamber', 'ghostpocalypse-2-the-call'),
    combat: scene('交火', 'darkling', 'volatile-reaction'),
    gameover: scene('求生终结', 'dark-times', 'heartbreaking'),
    story: scene('旅途', 'windswept', 'peaceful-desolation', 'measured-paces', 'trio-for-piano-cello-and-clarinet'),
});

export function resolveSurvivalBgmTrack(sceneKey, { skip, currentId, weather, mood, location } = {}) {
    const pool = SURVIVAL_BGM_SCENES[sceneKey]?.tracks;
    if (!pool) return null;
    if (skip) return pool[(pool.findIndex(t => t.id === currentId) + 1) % pool.length];
    if (sceneKey === 'story') {
        if (/悬疑|紧张|恐惧|诡异|tense|eerie|suspense|废墟|地下|遗迹|ruins|underground/i.test(`${mood} ${location}`)) return byId.get('measured-paces');
        if (/雨|雪|雷|rain|snow|thunder|storm/i.test(weather)) return byId.get('peaceful-desolation');
        if (/悲|难过|哀|伤心|sad|grief|mourning/i.test(mood)) return byId.get('trio-for-piano-cello-and-clarinet');
    }
    return pool[0];
}
