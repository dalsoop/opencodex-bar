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

<h3 align="center">AI 구독 사용량 확인 도구 (오픈코덱스 사용자용)</h3>

<p align="center">
  <a href="https://github.com/lidge-jun/opencodex">오픈코덱스</a>에 구독 계정을 모두 등록하시고, 어디서든 편하게 사용량을 확인하세요.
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
      <h3>남은 사용량 확인과 계정 교체</h3>
      <p>메뉴바에서 서비스마다 쓸 수 있는 계정 수와 남은 사용량을 바로 확인하세요.</p>
      <p>아이콘을 누르면 계정별 요금제와 남은 사용량, 초기화 시각이 표시됩니다. 사용량을 다 쓴 계정이 있으면 다른 계정을 누르세요. 오픈코덱스가 그 계정을 사용하기 시작합니다. Codex 계정에는 남은 한도 초기화 티켓 수도 함께 표시됩니다.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/popover-main.png" alt="서비스별 계정과 남은 사용량을 표시하는 OpenCodex Bar 패널" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>에이전트에게 맡기는 연결 설정</h3>
      <p>프롬프트를 복사해 Claude Code나 Codex에 붙여 넣으면, 에이전트가 앱을 오픈코덱스에 연결해 줍니다.</p>
      <p>주소와 Read Key를 직접 입력하셔도 됩니다.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/onboarding.png" alt="에이전트 자동 설정 탭과 수동 설정 탭이 있는 OpenCodex Bar 설정 창" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>메뉴바에 표시할 서비스 선택</h3>
      <p>서비스 이름 옆에 있는 별(<code>★</code> / <code>☆</code>)을 눌러, 자주 확인하는 서비스만 메뉴바에 표시하세요.</p>
      <p>갱신 주기와 언어(영어, 한국어)도 설정에서 바꿀 수 있습니다.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/popover-settings.png" alt="메뉴바에 표시할 서비스를 선택하는 OpenCodex Bar 설정 패널" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>휴대전화에서도 사용</h3>
      <p>Android와 iPhone에서도 같은 화면으로 사용량을 확인하고 계정을 바꿀 수 있습니다.</p>
    </td>
    <td width="58%" align="center">
      <img src="docs/store/iphone-1-accounts.png" alt="휴대전화에서 계정별 남은 사용량을 표시하는 OpenCodex Bar" width="46%" />
      <img src="docs/store/iphone-2-switch.png" alt="휴대전화에서 사용할 계정을 바꾸는 OpenCodex Bar" width="46%" />
    </td>
  </tr>
</table>

Antigravity, Grok, Claude, Codex, Cursor, 로컬 LLM처럼 오픈코덱스에 등록한 서비스가 모두 표시됩니다. 사용량을 다 썼거나 일시 중지한 계정은 흐리게 표시되므로, 지금 쓸 수 있는 계정을 쉽게 찾을 수 있습니다.

## 시작하기 전에

- 오픈코덱스가 실행 중이어야 합니다. 오픈코덱스 주소(예: `http://127.0.0.1:10100`)와 **Read Key**를 준비하세요.
- 오픈코덱스가 `GET /v1/hub-accounts`와 `POST /v1/hub-accounts/switch` 요청에 응답해야 합니다. 공식 릴리스에는 이 기능이 없으니, 영어 README의 [Hub API](README.md#for-developers) 항목을 먼저 확인하세요.

이 앱은 오픈코덱스에 등록된 계정의 사용량을 보여 주고, 사용할 계정을 바꿔 주는 도구입니다. 오픈코덱스 자체는 포함되어 있지 않으며, AI 서비스에 직접 로그인하지도 않습니다.

## 설치

[최신 릴리스](https://github.com/dalsoop/opencodex-bar/releases/latest)에서 사용하시는 기기에 맞는 파일을 내려받아 설치하세요.

| 기기 | 파일 |
| --- | --- |
| macOS (Apple Silicon) | `OpenCodex-Bar_<버전>_aarch64.dmg` |
| Windows | `OpenCodex-Bar_<버전>_x64-setup.exe` (또는 `.msi`) |
| Linux (Debian / Ubuntu) | `OpenCodex-Bar_<버전>_amd64.deb` |
| Android (arm64) | `OpenCodex-Bar_<버전>_arm64.apk` |

> **macOS에서는 한 가지를 더 해야 합니다.** 이 앱에는 Apple 서명이 없어서, 처음에는 macOS가 실행을 막습니다. 앱을 응용 프로그램 폴더로 옮긴 뒤 터미널에서 아래 명령을 한 번 실행하고 앱을 여세요.
>
> ```bash
> xattr -cr "/Applications/OpenCodex Bar.app"
> ```

Windows에서도 같은 이유로 SmartScreen 경고가 나올 수 있습니다. 경고가 나오면 **추가 정보 → 실행**을 누르세요.

Android에서는 브라우저나 파일 관리자가 앱을 설치할 수 있도록 허용해 주세요. 휴대전화에서는 **⚙ 설정**에 오픈코덱스 주소와 Read Key를 입력하면 됩니다. 휴대전화가 오픈코덱스에 직접 접속하므로 `127.0.0.1` 주소는 쓸 수 없습니다. iOS용 설치 파일은 아직 없으며, 소스에서 직접 빌드해야 합니다.

## 연결하기

앱을 처음 실행하면 설정 창이 나타납니다. 안내에 따라 세 단계만 진행하세요.

1. **동의하기**: 안내문을 읽고 동의 항목에 체크한 뒤 **시작하기**를 누르세요.
2. **오픈코덱스에 연결하기**: 두 가지 방법 중 편한 쪽을 고르세요.
   - **에이전트 자동 설정**: **프롬프트 복사**를 누르고, 복사한 프롬프트를 Claude Code나 Codex 같은 AI 에이전트에 붙여 넣으세요. 에이전트가 주소와 Read Key를 찾아 설정을 마치면, 설정 창이 자동으로 다음 단계로 넘어갑니다. 기다리지 않으려면 **지금 확인**을 누르세요.
   - **수동 설정**: **Hub 주소**와 **Read Key**를 입력하고 **연결 후 다음**을 누르세요. **로컬** 버튼을 누르면 기본 주소가 입력됩니다. Cloudflare Access를 사용하고 있다면 **Cloudflare Access (선택)**을 열어 Client ID와 Secret을 입력하세요.
3. **메뉴바에 표시할 서비스 고르기**: 자주 확인할 서비스를 선택하고 **시작하기**를 누르세요.

설정을 마치면 메뉴바(Windows와 Linux에서는 시스템 트레이)에 아이콘이 표시됩니다. 입력한 키는 이 컴퓨터에만 저장됩니다. 설정을 다시 하려면 **⚙ 설정 → 초기 설정 마법사**를 여세요.

## 주의사항

> [!WARNING]
> **이 앱은 프록시 방식으로 동작하는 비공식 도구입니다. 사용에 따른 책임은 모두 사용자 본인에게 있습니다.**
>
> - 프록시를 통해 AI 계정을 사용하거나 여러 계정을 바꿔 가며 사용하면 각 서비스의 이용약관을 위반할 수 있습니다. **계정 제한과 정지, 영구 차단, 과금, 데이터 손실을 포함한 모든 결과는 사용자 본인이 책임져야 합니다.**
> - 이 소프트웨어는 [MIT 라이선스](LICENSE)에 따라 **있는 그대로(AS IS)** 제공되며, 제작자는 어떠한 보증도 하지 않고 책임도 지지 않습니다.
> - 이 프로젝트는 OpenCodex, Anthropic, OpenAI, Google, xAI, Cursor와 관계가 없는 독립 프로젝트입니다.

---

## 개발자용

명령줄 사용법과 Hub API, 소스에서 빌드하는 방법은 영어 README의 [For Developers](README.md#for-developers) 항목을 확인하세요.

## 라이선스

[MIT](LICENSE)
