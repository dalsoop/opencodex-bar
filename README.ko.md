<h1 align="center">
  <img src="src-tauri/icons/128x128.png" alt="OpenCodex Bar 앱 아이콘" width="48" /><br />
  OpenCodex Bar
</h1>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><img src="https://img.shields.io/github/v/release/dalsoop/opencodex-bar?label=release&color=007aff" alt="최신 릴리스" /></a>
  <a href="https://github.com/dalsoop/opencodex-bar/releases"><img src="https://img.shields.io/github/downloads/dalsoop/opencodex-bar/total?color=34c759" alt="전체 다운로드 수" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux%20%C2%B7%20Android%20%C2%B7%20iOS-8e8e93" alt="지원 플랫폼: macOS, Windows, Linux, Android, iOS" />
  <a href="LICENSE"><img src="https://img.shields.io/github/license/dalsoop/opencodex-bar?color=8e8e93" alt="MIT 라이선스" /></a>
</p>

<h3 align="center">모든 AI 계정의 남은 사용량을 메뉴바에서. 계정 전환은 클릭 한 번.</h3>

<p align="center">
  <a href="#준비물">OpenCodex Hub</a> 뒤에서 AI 구독을 여러 개 쓰는 사람을 위한 앱입니다.<br />
  브라우저 탭을 열거나 대시보드를 뒤질 필요 없이, 메뉴바를 보고 한 번 누르면 됩니다.
</p>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><img src="https://img.shields.io/badge/Download-Latest%20Release-007aff?style=for-the-badge" alt="최신 릴리스 내려받기" height="44" /></a>
</p>

<p align="center"><sub>macOS (Apple Silicon) · Windows · Linux · Android · iOS (소스에서 빌드)</sub></p>

<p align="center"><a href="README.md">English</a> · <b>한국어</b></p>

<p align="center">
  <picture><source srcset='docs/screenshots/hero-demo.webp' type='image/webp'><img src='docs/screenshots/popover-main.png' alt='메뉴바 아이콘을 눌러 패널을 열고 클릭 한 번으로 계정을 전환하는 데모' width='760' /></picture>
</p>

## 기능

<table>
  <tr>
    <td width="42%" valign="top">
      <h3>메뉴바 표시와 원클릭 전환</h3>
      <p>메뉴바에 쓸 수 있는 계정 수와 활성 계정의 남은 사용량이 표시됩니다.</p>
      <p>패널을 열면 모든 계정의 요금제, 남은 사용량, 초기화 시각이 보이고, 다른 계정을 누르면 그 계정이 활성 계정이 됩니다. 허브가 초기화 티켓 수를 알려 주는 계정(Codex)은 남은 티켓 수도 표시합니다.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/popover-main.png" alt="프로바이더별 계정과 남은 사용량을 보여 주는 OpenCodex Bar 패널" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>AI 에이전트 또는 수동 설정, 3단계</h3>
      <p>프롬프트 하나를 복사해 Claude Code, Codex 같은 AI 에이전트에 붙여 넣으면 에이전트가 앱을 허브에 연결해 줍니다.</p>
      <p>직접 하고 싶다면 허브 주소와 Read Key만 입력하면 끝입니다.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/onboarding.png" alt="AI 에이전트 설정과 수동 설정 탭이 있는 OpenCodex Bar 설정 창" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>쓰는 것만 고정, 그리고 설정</h3>
      <p>메뉴바에 둘 프로바이더에 별표를 하면 나머지는 눈에 띄지 않게 물러납니다.</p>
      <p>갱신 주기, 언어(영어·한국어), 허브 연결은 작은 설정 패널 하나에 모여 있습니다.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/popover-settings.png" alt="고정한 프로바이더가 보이는 OpenCodex Bar 설정 패널" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>폰에서도</h3>
      <p>같은 계정 목록, 사용량 바, 한 번 눌러 전환하는 기능을 Android와 iPhone에서 전체 화면으로 씁니다.</p>
      <p>폰이 허브에 직접 접속하므로, 폰에서 허브에 닿을 수 있어야 합니다.</p>
    </td>
    <td width="58%" align="center">
      <img src="docs/store/iphone-1-accounts.png" alt="폰에서 계정별 남은 사용량을 보여 주는 OpenCodex Bar" width="46%" />
      <img src="docs/store/iphone-2-switch.png" alt="폰에서 활성 계정을 전환하는 OpenCodex Bar" width="46%" />
    </td>
  </tr>
</table>

Antigravity, Grok, Claude, Codex, Cursor, 로컬 LLM을 비롯해 허브가 알려 주는 모든 프로바이더와 함께 동작합니다. 소진됐거나 일시 중지된 계정은 흐리게 표시되어 쓸 수 있는 계정이 눈에 들어옵니다.

## 준비물

- 실행 중인 **OpenCodex Hub**와 그 주소(예: `http://127.0.0.1:10100`), 그리고 **Read Key**.
- 허브가 `GET /v1/hub-accounts`와 `POST /v1/hub-accounts/switch`에 응답해야 합니다. OpenCodex 공식 릴리스에는 이 둘이 없습니다. [Hub API](#개발자용)를 보세요.

OpenCodex Bar는 이미 갖고 있는 허브를 보고 전환하는 도구일 뿐입니다. 허브가 들어 있지 않고, AI 서비스에 직접 로그인하지도 않습니다.

## 설치

[최신 릴리스](https://github.com/dalsoop/opencodex-bar/releases/latest)에서 시스템에 맞는 파일을 받아 평소대로 설치합니다.

| 시스템 | 파일 |
| --- | --- |
| macOS (Apple Silicon) | `OpenCodex-Bar_<버전>_aarch64.dmg` |
| Windows | `OpenCodex-Bar_<버전>_x64-setup.exe` (또는 `.msi`) |
| Linux (Debian / Ubuntu) | `OpenCodex-Bar_<버전>_amd64.deb` |
| Android (arm64) | `OpenCodex-Bar_<버전>_arm64.apk` |

> **macOS는 한 단계가 더 있습니다.** Apple 서명이 없는 앱이라 처음에는 macOS가 열기를 거부합니다. 응용 프로그램 폴더로 옮긴 뒤 터미널에서 아래 명령을 한 번 실행하고 앱을 여세요.
>
> ```bash
> xattr -cr "/Applications/OpenCodex Bar.app"
> ```

Windows에서는 같은 이유로 SmartScreen 경고가 나올 수 있습니다. **추가 정보 → 실행**을 누르세요.

Android에서는 브라우저나 파일 관리자의 앱 설치를 허용해 주세요. 폰 앱에는 메뉴바가 없어서 곧바로 프로바이더와 계정 화면이 열립니다. **⚙ 설정**에서 허브 주소와 Read Key를 입력하세요. 폰에서 허브에 닿을 수 있어야 하므로 `127.0.0.1`은 쓸 수 없습니다. iOS는 아직 내려받을 파일이 없고 소스에서 빌드합니다(아래 참고).

## 첫 실행

앱을 처음 열면 3단계 설정 창이 나옵니다.

1. **동의하고 시작.** 안내를 읽고 동의 체크박스를 선택한 뒤 **시작하기**를 누릅니다.
2. **허브에 연결.** 두 가지 방법 중 하나를 고릅니다.
   - **AI 에이전트 설정**: **프롬프트 복사**를 눌러 Claude Code, Codex 같은 AI 에이전트에 붙여 넣고 기다립니다. 에이전트가 허브 주소와 Read Key를 찾아 앱을 설정하면 설정 창이 알아서 다음 단계로 넘어갑니다. 기다리기 싫으면 **지금 확인**을 누르세요.
   - **수동 설정**: **Hub 주소**와 **Read Key**를 입력하고(**로컬** 버튼은 기본 로컬 주소를 채워 줍니다) **연결 후 다음**을 누릅니다. 허브가 Cloudflare Access 뒤에 있으면 **Cloudflare Access (선택)**을 열어 Client ID와 Secret을 넣습니다.
3. **메뉴바에 무엇을 보일지 선택.** 고정할 프로바이더를 선택하고 **시작하기**를 누릅니다.

이게 전부입니다. 이제 메뉴바(Windows와 Linux에서는 시스템 트레이)에 아이콘이 있습니다. 키는 이 컴퓨터에만 저장됩니다. 설정을 다시 하려면 **⚙ 설정 → 초기 설정 마법사**를 여세요.

## 평소 사용

- **사용량 확인**: 메뉴바를 보거나, 아이콘을 눌러 전체 목록을 봅니다.
- **계정 전환**: 활성 계정이 아닌 계정을 누릅니다. 허브가 그 계정을 쓰기 시작합니다.
- **프로바이더 고정·해제**: 이름 옆의 별(`★` / `☆`)을 누릅니다.
- **지금 새로고침**: 패널의 `↻`를 누릅니다.

## 주의사항

> [!WARNING]
> **공식적이지 않은 프록시 방식의 도구이며, 사용에 따른 책임은 전적으로 사용자 본인에게 있습니다.**
>
> - 프록시를 통한 AI 계정 사용과 다계정 전환은 각 서비스의 이용약관 위반이 될 수 있습니다. **계정 제한·정지·영구 차단, 과금, 데이터 손실 등 모든 결과는 사용자 본인의 책임입니다.**
> - 본 소프트웨어는 [MIT 라이선스](LICENSE)에 따라 **"있는 그대로(AS-IS)"** 제공되며, 제작자는 어떠한 보증도 책임도 지지 않습니다.
> - 본 프로젝트는 OpenCodex, Anthropic, OpenAI, Google, xAI, Cursor와 무관한 독립 프로젝트입니다.

---

## 개발자용

명령줄 사용법, Hub API, 소스 빌드 방법은 [영어 README의 For Developers](README.md#for-developers)에 있습니다.

## 라이선스

[MIT](LICENSE)
