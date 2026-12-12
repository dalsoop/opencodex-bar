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

<h3 align="center">모든 AI 계정의 남은 사용량을 메뉴바에서 확인하고, 클릭 한 번으로 계정을 전환합니다.</h3>

<p align="center">
  <a href="#준비물">OpenCodex Hub</a>로 AI 구독 여러 개를 함께 사용하는 분을 위한 앱입니다.<br />
  브라우저 탭을 열거나 대시보드를 찾아볼 필요 없이, 메뉴바를 확인하고 한 번만 누르면 됩니다.
</p>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><img src="https://img.shields.io/badge/Download-Latest%20Release-007aff?style=for-the-badge" alt="최신 릴리스 내려받기" height="44" /></a>
</p>

<p align="center"><a href="README.md">English</a> · <b>한국어</b></p>

<p align="center">
  <picture><source srcset='docs/screenshots/hero-demo.webp' type='image/webp'><img src='docs/screenshots/popover-main.png' alt='메뉴바 아이콘을 눌러 패널을 열고, 클릭 한 번으로 계정을 전환하는 과정을 보여 주는 데모' width='760' /></picture>
</p>

## 기능

<table>
  <tr>
    <td width="42%" valign="top">
      <h3>메뉴바 표시와 계정 전환</h3>
      <p>메뉴바에는 사용할 수 있는 계정의 수와 활성 계정의 남은 사용량이 표시됩니다.</p>
      <p>패널을 열면 모든 계정의 요금제와 남은 사용량, 초기화 시각을 확인할 수 있으며, 다른 계정을 누르면 그 계정이 활성 계정으로 바뀝니다. 허브가 초기화 티켓 수를 제공하는 Codex 계정에는 남은 티켓 수도 함께 표시됩니다. <code>↻</code> 버튼을 누르면 즉시 새로 고칩니다.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/popover-main.png" alt="프로바이더별 계정과 남은 사용량을 표시하는 OpenCodex Bar 패널" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>에이전트 자동 설정과 수동 설정</h3>
      <p>프롬프트 하나를 복사해 Claude Code나 Codex 같은 AI 에이전트에 붙여 넣으면, 에이전트가 앱을 허브에 연결합니다.</p>
      <p>직접 설정하려면 허브 주소와 Read Key를 입력하면 됩니다.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/onboarding.png" alt="에이전트 자동 설정 탭과 수동 설정 탭이 있는 OpenCodex Bar 설정 창" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>프로바이더 고정과 설정</h3>
      <p>프로바이더 이름 옆에 있는 별(<code>★</code> / <code>☆</code>)을 누르면 해당 프로바이더를 메뉴바에 고정하거나 고정을 해제할 수 있습니다.</p>
      <p>갱신 주기와 언어(영어, 한국어), 허브 연결 정보는 설정 패널 한 곳에서 변경합니다.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/popover-settings.png" alt="고정한 프로바이더가 표시된 OpenCodex Bar 설정 패널" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>휴대전화 지원</h3>
      <p>Android와 iPhone에서는 같은 계정 목록과 사용량 표시, 계정 전환 기능을 전체 화면으로 사용할 수 있습니다.</p>
    </td>
    <td width="58%" align="center">
      <img src="docs/store/iphone-1-accounts.png" alt="휴대전화에서 계정별 남은 사용량을 표시하는 OpenCodex Bar" width="46%" />
      <img src="docs/store/iphone-2-switch.png" alt="휴대전화에서 활성 계정을 전환하는 OpenCodex Bar" width="46%" />
    </td>
  </tr>
</table>

Antigravity, Grok, Claude, Codex, Cursor, 로컬 LLM을 포함하여 허브가 제공하는 모든 프로바이더를 표시합니다. 한도가 소진되었거나 일시 중지된 계정은 흐리게 표시되므로, 사용할 수 있는 계정을 쉽게 구분할 수 있습니다.

## 준비물

- 실행 중인 **OpenCodex Hub**가 필요하며, 허브 주소(예: `http://127.0.0.1:10100`)와 **Read Key**를 알고 있어야 합니다.
- 허브가 `GET /v1/hub-accounts`와 `POST /v1/hub-accounts/switch` 요청에 응답해야 합니다. OpenCodex 공식 릴리스에는 이 두 엔드포인트가 포함되어 있지 않으므로, 영어 README의 [Hub API](README.md#for-developers) 항목을 확인하시기 바랍니다.

OpenCodex Bar는 이미 운영 중인 허브의 정보를 표시하고 활성 계정을 전환하는 도구입니다. 허브를 포함하고 있지 않으며, AI 서비스에 직접 로그인하지도 않습니다.

## 설치

[최신 릴리스](https://github.com/dalsoop/opencodex-bar/releases/latest)에서 사용 중인 시스템에 해당하는 파일을 내려받아 설치합니다.

| 시스템 | 파일 |
| --- | --- |
| macOS (Apple Silicon) | `OpenCodex-Bar_<버전>_aarch64.dmg` |
| Windows | `OpenCodex-Bar_<버전>_x64-setup.exe` (또는 `.msi`) |
| Linux (Debian / Ubuntu) | `OpenCodex-Bar_<버전>_amd64.deb` |
| Android (arm64) | `OpenCodex-Bar_<버전>_arm64.apk` |

> **macOS에서는 한 가지 단계가 더 필요합니다.** 이 앱에는 Apple 서명이 없기 때문에 macOS가 처음에는 실행을 차단합니다. 앱을 응용 프로그램 폴더로 옮긴 다음, 터미널에서 아래 명령을 한 번 실행한 뒤에 앱을 여시기 바랍니다.
>
> ```bash
> xattr -cr "/Applications/OpenCodex Bar.app"
> ```

Windows에서도 같은 이유로 SmartScreen 경고가 표시될 수 있습니다. 이 경우에는 **추가 정보 → 실행**을 선택합니다.

Android에서는 브라우저나 파일 관리자가 앱을 설치할 수 있도록 허용해야 합니다. 휴대전화용 앱에는 설정 창이 없으므로 **⚙ 설정**에서 허브 주소와 Read Key를 입력합니다. 휴대전화가 허브에 직접 접속하기 때문에 `127.0.0.1` 주소는 사용할 수 없습니다. iOS용 설치 파일은 아직 제공하지 않으며, 소스에서 직접 빌드해야 합니다.

## 첫 실행

앱을 처음 실행하면 3단계로 구성된 설정 창이 표시됩니다.

1. **동의 후 시작**: 안내문을 읽고 동의 항목을 선택한 다음 **시작하기**를 누릅니다.
2. **허브 연결**: 다음 두 가지 방법 중 하나를 선택합니다.
   - **에이전트 자동 설정**: **프롬프트 복사**를 누른 다음, 복사된 프롬프트를 Claude Code나 Codex 같은 AI 에이전트에 붙여 넣습니다. 에이전트가 허브 주소와 Read Key를 찾아 앱을 설정하면, 설정 창이 이를 감지하여 다음 단계로 넘어갑니다. 바로 확인하려면 **지금 확인**을 누릅니다.
   - **수동 설정**: **Hub 주소**와 **Read Key**를 입력한 다음 **연결 후 다음**을 누릅니다. **로컬** 버튼을 누르면 기본 로컬 주소가 입력됩니다. 허브가 Cloudflare Access를 사용한다면 **Cloudflare Access (선택)** 항목을 열어 Client ID와 Secret을 입력합니다.
3. **메뉴바에 표시할 프로바이더 선택**: 고정할 프로바이더를 선택한 다음 **시작하기**를 누릅니다.

설정을 마치면 메뉴바(Windows와 Linux에서는 시스템 트레이)에 아이콘이 표시됩니다. 입력한 키는 사용 중인 컴퓨터에만 저장됩니다. 설정을 다시 진행하려면 **⚙ 설정 → 초기 설정 마법사**를 엽니다.

## 주의사항

> [!WARNING]
> **이 앱은 프록시 방식으로 동작하는 비공식 도구이며, 사용에 따른 책임은 전적으로 사용자 본인에게 있습니다.**
>
> - 프록시를 통해 AI 계정을 사용하거나 여러 계정을 전환하며 사용하는 행위는 각 서비스의 이용약관을 위반할 수 있습니다. **계정 제한과 정지, 영구 차단, 과금, 데이터 손실을 포함한 모든 결과는 사용자 본인이 책임져야 합니다.**
> - 이 소프트웨어는 [MIT 라이선스](LICENSE)에 따라 **있는 그대로(AS IS)** 제공되며, 제작자는 어떠한 보증도 하지 않고 책임도 지지 않습니다.
> - 이 프로젝트는 OpenCodex, Anthropic, OpenAI, Google, xAI, Cursor와 관계가 없는 독립 프로젝트입니다.

---

## 개발자용

명령줄 사용법과 Hub API, 소스 빌드 방법은 영어 README의 [For Developers](README.md#for-developers) 항목에서 확인할 수 있습니다.

## 라이선스

[MIT](LICENSE)
