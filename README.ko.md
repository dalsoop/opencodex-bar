<h1 align="center">
  <img src="src-tauri/icons/128x128.png" alt="GUJO OpenCodex Bar 앱 아이콘" width="48" /><br />
  GUJO OpenCodex Bar
</h1>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><img src="https://img.shields.io/github/v/release/dalsoop/opencodex-bar?label=release&color=007aff" alt="최신 릴리스" /></a>
  <a href="https://github.com/dalsoop/opencodex-bar/releases"><img src="https://img.shields.io/github/downloads/dalsoop/opencodex-bar/total?color=34c759" alt="전체 다운로드 수" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux%20%C2%B7%20Android%20%C2%B7%20iOS-8e8e93" alt="지원 플랫폼: macOS, Windows, Linux, Android, iOS" />
  <a href="LICENSE"><img src="https://img.shields.io/github/license/dalsoop/opencodex-bar?color=8e8e93" alt="MIT 라이선스" /></a>
</p>

<h3 align="center">AI 구독 사용량 확인 상태바 (<a href="https://github.com/lidge-jun/opencodex">오픈코덱스</a> 사용자용)</h3>

<p align="center">
  AI 구독 사용량을 한눈에 모아서 보세요.
</p>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><img src="https://img.shields.io/badge/Download-Latest%20Release-007aff?style=for-the-badge" alt="최신 릴리스 내려받기" height="44" /></a>
</p>

<p align="center"><a href="README.md">English</a> · <b>한국어</b></p>

<p align="center">
  <img src='docs/screenshots/popover-main.png' alt='GUJO OpenCodex Bar 패널: 프로바이더마다 계정별로 할당량을 얼마나 사용했는지 보여 줍니다' width='760' />
</p>

## 휴대전화 화면

<p align="center">
  <img src="docs/store/iphone-1-accounts.png" alt="휴대전화 화면: 계정별 할당량 사용량" width="260" />
  &nbsp;&nbsp;
  <img src="docs/store/iphone-2-switch.png" alt="휴대전화 화면: 사용할 계정 바꾸기" width="260" />
</p>

## 시작하기 전에

- 실행 중인 오픈코덱스와 그 주소, **Read Key**가 필요합니다.
- 공식 오픈코덱스만으로는 동작하지 않습니다. 추가로 필요한 기능은 영어 README의 [Hub API](README.md#for-developers) 항목에 있습니다.

## 설치

[최신 릴리스](https://github.com/dalsoop/opencodex-bar/releases/latest)에서 내려받으세요.

| 기기 | 파일 |
| --- | --- |
| macOS (Apple Silicon) | `OpenCodex-Bar_<버전>_aarch64.dmg` |
| Windows | `OpenCodex-Bar_<버전>_x64-setup.exe` (또는 `.msi`) |
| Linux (Debian / Ubuntu) | `OpenCodex-Bar_<버전>_amd64.deb` |
| Android (arm64) | `OpenCodex-Bar_<버전>_arm64.apk` |

iOS용 설치 파일은 아직 없습니다.

macOS에서 앱 이름은 **GUJO OpenCodex Bar**로 표시됩니다. 기존 설치 경로와 로그인 항목을 유지하기 위해 파일 이름은 `OpenCodex Bar.app`으로 둡니다.

**GitHub에서 내려받은 macOS용 앱**은 응용 프로그램 폴더로 옮긴 뒤, 터미널에서 아래 명령을 한 번 실행하세요. Apple 서명이 없는 앱이라서, 이 명령을 실행하지 않으면 열리지 않습니다.

```bash
xattr -cr "/Applications/OpenCodex Bar.app"
```

**Gujo에서 설치한 macOS용 앱:** 메뉴 막대 아이콘을 우클릭하고 **업데이트 확인…**을 선택하세요. 브라우저에서 같은 코드를 확인하고 승인하면 자동으로 업데이트를 확인합니다. Gujo가 발급하는 기기 키는 이 상품뿐 아니라 계정 전체에 적용됩니다. 앱은 이 키를 오픈코덱스 Read Key와 별도로 키체인에 저장합니다. 키를 폐기하려면 **Gujo 업데이트 계정… → 로그아웃**을 선택하세요. GitHub 배포본에는 Gujo 업데이트 기능이 없습니다.

**Windows**에서 SmartScreen 경고가 나오면 **추가 정보 → 실행**을 누르세요.

## 연결하기

처음 실행하면 설정 창이 나타납니다. 오픈코덱스 주소와 Read Key를 입력하세요.

**프롬프트 복사**를 눌러 Claude Code나 Codex에 붙여 넣으면, 에이전트가 대신 입력해 줍니다.

<img src="docs/screenshots/onboarding.png" alt="에이전트 자동 설정 탭과 수동 설정 탭이 있는 설정 창" width="420" />

휴대전화에서는 **⚙ 설정**에 입력합니다. 이때 `127.0.0.1` 주소는 쓸 수 없습니다.

## 주의사항

> [!WARNING]
> **프록시 방식으로 동작하는 비공식 도구입니다. 사용에 따른 책임은 모두 사용자 본인에게 있습니다.**
>
> - 프록시를 통해 AI 계정을 사용하거나 여러 계정을 바꿔 가며 사용하면 각 서비스의 이용약관을 위반할 수 있습니다. 계정 제한과 정지, 과금, 데이터 손실을 포함한 모든 결과는 사용자 본인이 책임져야 합니다.
> - [MIT 라이선스](LICENSE)에 따라 있는 그대로 제공되며, 제작자는 보증하지 않고 책임도 지지 않습니다.
> - OpenCodex, Anthropic, OpenAI, Google, xAI, Cursor와 관계가 없는 독립 프로젝트입니다.

## 개발자용

명령줄 사용법과 Hub API, 빌드 방법은 영어 README의 [For Developers](README.md#for-developers) 항목을 확인하세요.

## 라이선스

[MIT](LICENSE). `ui/public/locales/opencodex.*.json`의 문구는 [OpenCodex](https://github.com/lidge-jun/opencodex)에서 가져왔습니다(MIT, © 2026 opencodex contributors).
