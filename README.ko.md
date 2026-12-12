# OpenCodex Bar

[English](README.md) · 한국어

[OpenCodex](https://github.com/lidge-jun/opencodex) 허브에 연결된 AI 계정마다 사용량이 얼마나 남았는지 보여 주고, 클릭 한 번으로 활성 계정을 바꿉니다. macOS·Windows·Linux에서는 메뉴바에 있고, Android와 iOS에서는 전체 화면 앱으로 실행됩니다.

<picture><source srcset="docs/screenshots/hero-demo.webp" type="image/webp"><img src="docs/screenshots/popover-main.png" alt="메뉴바 아이콘을 누르면 프로바이더별 계정과 남은 사용량이 나오고, 다른 계정을 누르면 그 계정이 활성 계정이 된다" width="760" /></picture>

## 설치하기 전에

- **이미 운영 중인 허브가 있어야 합니다.** 이 앱은 허브에서 값을 읽고, 어떤 계정을 쓸지 허브에 알려 줄 뿐입니다. 허브가 들어 있지 않고, AI 서비스에 직접 로그인하지도 않습니다.
- **허브가 엔드포인트 두 개를 추가로 제공해야 합니다.** OpenCodex 공식 릴리스에는 없는 것입니다. [허브가 제공해야 하는 것](#허브가-제공해야-하는-것)을 보세요.
- **비공식 도구이며, 사용에 따른 책임은 모두 사용자에게 있습니다.** AI 계정을 프록시로 쓰거나 여러 계정을 바꿔 가며 쓰면 각 서비스의 이용약관 위반이 될 수 있습니다. 계정 제한·정지, 과금, 데이터 손실은 사용자가 감수해야 합니다. 소프트웨어는 [MIT 라이선스](LICENSE)에 따라 있는 그대로 제공되고, OpenCodex·Anthropic·OpenAI·Google·xAI·Cursor와 관계가 없습니다.

## 설치

[최신 릴리스](https://github.com/dalsoop/opencodex-bar/releases/latest)에서 받습니다.

| 시스템 | 파일 | 처음 실행할 때 |
| --- | --- | --- |
| macOS (Apple Silicon) | `OpenCodex-Bar_<버전>_aarch64.dmg` | Apple 서명이 없습니다. 응용 프로그램 폴더로 옮긴 뒤 `xattr -cr "/Applications/OpenCodex Bar.app"`를 한 번 실행하세요. |
| Windows | `OpenCodex-Bar_<버전>_x64-setup.exe` 또는 `.msi` | SmartScreen 경고가 나오면 **추가 정보 → 실행**을 누릅니다. |
| Linux (Debian, Ubuntu) | `OpenCodex-Bar_<버전>_amd64.deb` | |
| Android (arm64) | `OpenCodex-Bar_<버전>_arm64.apk` | 브라우저나 파일 관리자의 앱 설치를 허용합니다. |
| iOS | 내려받을 파일 없음 | [소스에서 빌드](docs/building.md#ios)합니다. |

## 허브에 연결

처음 실행하면 설정 창이 **허브 주소**와 **Read Key**를 묻습니다. 허브가 Cloudflare Access 뒤에 있으면 **Cloudflare Access (선택)**에 서비스 토큰을 넣습니다.

직접 입력하는 대신 **프롬프트 복사**를 눌러 같은 컴퓨터의 Claude Code, Codex 같은 코딩 에이전트에 붙여 넣어도 됩니다. 에이전트가 [명령줄](docs/cli.md)로 앱을 설정하고, 설정 창은 알아서 다음 단계로 넘어갑니다.

폰에는 설정 창이 없습니다. **⚙ 설정**에서 같은 두 값을 입력하세요. 폰이 허브에 직접 접속하므로 `127.0.0.1`은 쓸 수 없습니다.

키는 기기 밖으로 나가지 않습니다.

## 사용

- 메뉴바에는 고정한 프로바이더마다 쓸 수 있는 계정 수와 활성 계정의 남은 사용량이 나옵니다.
- 아이콘을 누르면 모든 계정의 요금제, 구간별 남은 사용량, 초기화 시각이 보입니다.
- 다른 계정이나 그 계정의 **전환** 버튼을 누르면 허브의 활성 계정이 바뀝니다.
- 프로바이더 옆의 별을 누르면 메뉴바에 고정하거나 뺄 수 있습니다.
- 허브가 10분 넘게 갱신하지 않은 값에는 언제 조회한 값인지 표시됩니다. 활성 계정만 갱신하는 허브가 많습니다.
- Codex 계정은 허브가 알려 주면 남은 한도 초기화 티켓 수도 표시합니다.

## 허브가 제공해야 하는 것

두 엔드포인트 모두 `x-opencodex-hub-accounts-key` 헤더로 Read Key를 받습니다.

| 요청 | 용도 |
| --- | --- |
| `GET /v1/hub-accounts` | `{ "schemaVersion": 1, "providers": { "<프로바이더>": [계정, ...] } }`을 돌려줍니다. |
| `POST /v1/hub-accounts/switch` | 본문 `{ "provider": "...", "idSuffix": "...." }`. 그 계정을 활성 계정으로 만듭니다. |

계정에는 `id`(앱은 마지막 네 글자만 보관), `email`, `plan`, `active`, `paused`, `needsReauth`, `quota`가 있습니다. `quota`에는 `fiveHourPercent`, `weeklyPercent`, `monthlyPercent`(사용한 비율)와 각각의 `...ResetAt` 시각, `customWindows`(`label`, `percent`, `resetAt`), `resetCredits`, `updatedAt`이 들어갈 수 있습니다. 시각은 에포크 기준 밀리초입니다. 허브가 보내지 않은 항목은 표시하지 않습니다.

## 더 보기

아래 문서는 영어입니다.

- [명령줄](docs/cli.md): 스크립트에서 설정·확인·전환하기.
- [소스에서 빌드](docs/building.md): 데스크톱, Android, iOS.
