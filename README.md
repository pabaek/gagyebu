# 가계부 (내가 쓰는 것)

뱅크샐러드 내보내기 파일로 만드는 개인 가계부 화면. 저장소에는 화면 코드만 있고 내역, 사람 이름, 분류 규칙, 이메일은 없다. 올리지 말 것.

- 저장: 비밀번호로 만든 열쇠로 잠근 글자만 Firestore에 올라간다. 비밀번호와 풀린 내역은 기기 밖으로 나가지 않는다 (`store.js`).
- 개인 분류 규칙은 내역과 함께 잠겨 저장된다. `rules.js`에는 누구에게나 맞는 규칙만 둔다.
- `dashboard.js`, `catman.js`, `app.css`: 화면. `core.js`: 파일 읽기. `cloud.js`: 로그인과 저장소. `ui.js`: 잠금 화면, 파일 넣기, 백업. `mobile.js`: 앱 설치와 뒤로가기.
- 새 파일을 더하면 `index.html`의 script와 `sw.js`의 SHELL에도 넣는다.
- 고치면 바로 https://pabaek.github.io/gagyebu/ 에 반영된다.
