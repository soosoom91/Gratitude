# 앱 출시: 알림과 홈 화면 위젯

## 지금 되는 것 (웹/PWA)
- `manifest.webmanifest` + `sw.js` + 아이콘: 휴대폰 브라우저에서 "홈 화면에 추가"로 앱처럼 설치돼요.
- 설정 > 알림: 앱이 백그라운드에 있을 때, 물이 필요하거나 수확할 때, 새잎이 났을 때 알려요.
  3시간에 한 번까지만, 밤 10시~아침 8시에는 보내지 않아요.
- 한계: 웹 알림은 앱(탭)이 완전히 닫히면 오지 않아요. iOS는 홈 화면에 설치한 PWA(16.4+)에서만 알림이 돼요.

## 앱스토어 출시 때 필요한 것
1. **Capacitor로 감싸기**: `npm i @capacitor/core @capacitor/cli && npx cap init` 후 `garden/`을 webDir로 지정 → `npx cap add ios`, `npx cap add android`.
2. **예약 알림**: `@capacitor/local-notifications`로 "다음에 목마를 시각"을 미리 계산해 예약해요(앱이 꺼져 있어도 와요).
3. **홈 화면 위젯** (네이티브 코드가 꼭 필요해요)
   - iOS: WidgetKit 확장(SwiftUI). 앱과 App Group으로 상태(JSON)를 공유하고, 위젯은 식물 이름·물 상태·다음 수확일을 보여 줘요.
   - Android: Jetpack Glance 위젯. SharedPreferences로 같은 JSON을 읽어요.
   - 웹 쪽에서는 저장할 때마다 `{식물, 수분, 다음 수확}` 요약을 네이티브 저장소에 써 주는 작은 플러그인 하나만 있으면 돼요.
