# 야식 대통합! K-간식 합치기 🍢

별사탕 → 경단 → 미니붕어빵 → 군만두 → 호떡 → 어묵꼬치 → 떡볶이 → 핫도그 → 김밥 → 후라이드 치킨 → 황금 왕통닭.
같은 K-간식을 떨어뜨려 합치는 **수박게임 방식 물리 퍼즐** 웹게임입니다.

- **플레이**: https://wpzmdlaek-cell.github.io/k-snack-merge/
- **짧은 링크**: https://is.gd/EapBQv
- 설치 없이 브라우저에서 바로 실행 · PWA 지원(홈 화면에 추가하면 앱처럼 실행) · 오프라인 플레이 가능

## 플레이 방법

1. 화면을 좌우로 드래그해 위치를 정하고 손을 떼면 간식이 떨어집니다. (연타 방지 0.45초)
2. 같은 간식끼리 닿으면 한 단계 위로 합쳐지고, 짧은 시간 안에 연속 합체하면 콤보 보너스가 붙습니다.
3. 위험선을 2.6초 이상 넘치면 영업 종료!
4. 한 판에 폭탄(가장 작은 간식 3개 제거)과 통 흔들기(간식 튕기기)를 각 1회 사용할 수 있습니다.

| 단계 | 간식 | 합체 점수 |
| --- | --- | --- |
| 1 | 별사탕 | - |
| 2 | 경단 | - |
| 3 | 미니붕어빵 | +10 |
| 4 | 군만두 | +20 |
| 5 | 호떡 | +35 |
| 6 | 어묵꼬치 | +55 |
| 7 | 떡볶이 | +85 |
| 8 | 핫도그 | +130 |
| 9 | 김밥 | +200 |
| 10 | 후라이드 치킨 | +300 |
| 11 | 황금 왕통닭 | +450 |

## 파일 구성

이 저장소는 GitHub 웹 업로드 환경에 맞춰 **하위 폴더 없이 루트에 평평하게** 올려져 있습니다.
`index.html`이 `style.css`, `*.js`를 루트 기준으로 불러옵니다.

| 파일 | 설명 |
| --- | --- |
| `index.html` | 화면 마크업 |
| `style.css` | UI 스타일 (포장마차 크림+오렌지 톤) |
| `art.js` | 11단계 간식 Canvas 벡터 아트 + 스프라이트 캐시 |
| `audio.js` | Web Audio 효과음 합성 (콤보 음계 상승) |
| `game.js` | 물리·합체·점수·아이템·결과 카드·광고 슬롯 |
| `matter.min.js` | Matter.js 0.19.0 (MIT) |
| `jua-korean.woff2`, `jua-latin.woff2` | Jua 웹폰트 서브셋 (OFL) |
| `manifest.json`, `sw.js` | PWA 매니페스트·오프라인 캐시 |
| `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` 등 | 앱 아이콘 |

## 기술 포인트

- Matter.js 2D 강체 물리(원형 충돌·구르기·반발력), 60fps 고정 타임스텝(16.67ms)
- 시스템 이모지 없이 간식 11종을 Canvas 경로·그라디언트로 직접 그려 스프라이트화 → 기기·OS에서 동일한 화면
- 합체 파티클, `2 COMBO!` 플로팅 텍스트, 진동, 화면 흔들림
- 결과 카드 PNG를 Canvas로 생성해 다운로드(`k-snack-merge-{점수}점.png`), 도전 링크 텍스트 복사
- 광고 슬롯 분리: 하단 배너/게임오버 모달 각각 `AD_CONFIG`에서 설정, `html`에 애드센스·애드핏 코드를 넣으면 교체됨
- `reward` 항목은 폭탄·흔들기 충전용 리워드 광고(AdMob 등) 연동 지점

## 광고 연결 예시

```js
var AD_CONFIG = {
  enabled: true,
  bottomBanner: { enabled: true, sponsor: '브랜드명', text: '문구', html: '<ins class="adsbygoogle" ...></ins>' },
  gameOver:     { enabled: true, sponsor: '브랜드명', text: '문구', html: '' },
  reward:       { enabled: false, provider: null, unitId: null }
};
```

## 수정 후 배포

파일을 고친 뒤 같은 이름으로 업로드하면 1~2분 내 GitHub Pages에 반영됩니다.
서비스 워커 캐시는 `sw.js`의 `CACHE` 값을 올려야 기존 방문자에게 새 버전이 적용됩니다.

## 라이선스

- 게임 코드·아트: 이 저장소
- Matter.js: MIT
- Jua 폰트: SIL Open Font License 1.1
