export type Lang = 'en' | 'ko'

export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'EN' },
  { id: 'ko', label: '한국어' },
]

export const STRINGS = {
  en: {
    title: 'Seoul Voxel — a realtime 3D world built together',
    tagline: ['A 3D world that Seoul Builder Day attendees ', 'build together in realtime', '. Click to place a block.'],
    online: (n: number) => `${n} online`,
    blocks: (n: string) => `${n} blocks`,
    builders: (n: number) => `${n} ${n === 1 ? 'builder' : 'builders'}`,
    placed: (who: string) => `${who} placed a block`,
    nickname: 'Nickname',
    anon: 'Anonymous',
    eraser: 'Eraser',
    eraserOn: 'Eraser ON',
    timelapse: 'Timelapse',
    replaying: (n: number, total: number) => `Replaying ${n}/${total}`,
    qr: 'Join via QR',
    qrTitle: 'Scan with your phone and build with us',
    hint: 'Drag: rotate · Wheel: zoom · Right-click/Shift+click: erase · 1-9: color',
    loading: 'Loading world…',
    nicks: ['Tiger', 'Magpie', 'Haechi', 'Otter', 'Cat', 'Raccoon', 'Crane', 'Panda', 'Fox', 'Owl'],
  },
  ko: {
    title: 'Seoul Voxel — 함께 쌓는 실시간 3D 월드',
    tagline: ['서울 빌더데이 참가자들이 ', '실시간으로 함께 쌓는', ' 3D 월드. 클릭해서 블록을 놓아보세요.'],
    online: (n: number) => `${n}명 접속 중`,
    blocks: (n: string) => `${n} 블록`,
    builders: (n: number) => `${n} 빌더`,
    placed: (who: string) => `${who}님이 블록을 쌓았어요`,
    nickname: '닉네임',
    anon: '익명',
    eraser: '지우개',
    eraserOn: '지우개 ON',
    timelapse: '타임랩스',
    replaying: (n: number, total: number) => `재생 중 ${n}/${total}`,
    qr: 'QR 참여',
    qrTitle: '폰으로 스캔하고 같이 쌓아요',
    hint: '드래그: 회전 · 휠: 확대 · 우클릭/Shift+클릭: 지우기 · 1-9: 색상',
    loading: '월드 불러오는 중…',
    nicks: ['호랑이', '까치', '해치', '수달', '고양이', '너구리', '두루미', '판다', '여우', '부엉이'],
  },
}

export function loadLang(): Lang {
  const saved = localStorage.getItem('voxel-lang')
  return saved === 'ko' || saved === 'en' ? saved : 'en'
}
