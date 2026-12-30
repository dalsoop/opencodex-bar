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

메뉴 막대의 아이콘을 누르면 열립니다. 자리가 모자라 macOS가 아이콘을 숨겼다면 앱을 다시 여세요. Mac에서는 같은 내용이 창으로 나옵니다. 창을 닫아도 앱은 메뉴 막대에 그대로 있습니다.

## 탭 네 개

- **계정**: 계정마다 한 줄씩, 오픈코덱스가 쓰는 순서대로 봅니다. 지금 쓰는 계정, 다음에 쓸 계정, 나중에 돌아오는 계정 순이고 일시 중지한 계정이 맨 끝입니다. 줄마다 5시간과 주간 할당을 각각 얼마나 썼는지와 초기화까지 남은 시간이 보입니다. 줄에 마우스를 올리거나 키보드로 옮겨 가면 한도별 사용량과 초기화 시각, 막힌 이유가 나옵니다. 줄을 누르면 구독을 결제한 날을 적어 둘 수 있고, 다음 결제일은 매달 저절로 계산됩니다. 해지한 구독이면 만료일을 적습니다. 제공자의 구독 페이지도 그 계정만의 브라우저 프로필에서 열 수 있습니다. 적은 날짜는 이 컴퓨터에만 저장됩니다.

  로그인이 끊긴 계정에는 **로그인 만료**와 **다시 로그인** 버튼이 나옵니다. 누르면 그 계정의 브라우저 프로필에서 제공자 페이지가 열립니다. Claude는 페이지에 나온 코드를 계정 아래 칸에 붙여넣고, 나머지는 페이지에서 승인하면 됩니다. 페이지에 입력할 코드는 클립보드에 복사되어 있습니다. 끝나면 줄이 저절로 원래대로 돌아오고, 실수로 다른 계정에 로그인해도 바뀌는 것은 없습니다. **＋ 계정 추가**도 같은 방식입니다. 줄을 누르면 계정을 일시 중지하거나 다시 켜고, 오픈코덱스가 먼저 쓸지 나중에 쓸지도 정할 수 있습니다. 계정 삭제는 오픈코덱스 페이지에서 합니다.
- **프로그램**: 이 컴퓨터의 Claude Code와 Codex가 오픈코덱스를 거치는지, 원래 제공자에 바로 연결되는지를 보고 바꿉니다. 마지막으로 답한 모델과 계정도 나옵니다. 계정이 거부되거나, 모두 사용했거나, 오픈코덱스가 멈추면 탭에 표시됩니다. 바꾸기 전에 항상 묻고, 되돌릴 수 있습니다.
- **모델**: 두 가지로 봅니다. **모든 모델**은 오픈코덱스의 모든 모델을 프로바이더별로 보여 주고, 오픈코덱스의 스위치로 하나씩 켜고 끕니다. **켜진 모델**은 프로그램에 실제로 나오는 것만 보여 줍니다. 모델마다 한 줄이고, 그 위에 답할 계정이 나오며, 지금 답할 계정이 없으면 회색입니다. 직접 만든 항목은 표시를 붙여 맨 위에 둡니다. 여러 모델에 차례로 묻는 **릴레이**는 지금 어느 모델이 답하고 언제 다음으로 넘기는지, 모델 하나의 **별명**은 무엇을 가리키는지 보여 주고, **직접 추가**한 모델도 구분됩니다. 릴레이가 OpenAI 모델의 이름을 쓰면 그렇다고 알려 줍니다. 끈 모델은 모든 컴퓨터의 모델 선택 목록에서 빠지지만, 이름으로 직접 요청하면 계속 답합니다. 프로바이더마다 지금 보이는 모델을 한 번에 바꾸는 **모두 켜기**와 **모두 끄기**가 있고, **되돌리기**를 누르면 바꾸기 전 상태로 정확히 돌아갑니다. [리더](README.md#for-developers)가 있는 허브에서는 최근에 쓰였거나 오픈코덱스 설정에 들어 있는 모델에 표시가 붙고, 모델 이름을 누르면 그 모델이 답하게 바꿀 수 있습니다. 이 컴퓨터의 새 작업에만, 또는 모든 컴퓨터의 Claude 작업에 적용됩니다.
- **쿠폰**: 모든 계정의 사용량 리셋을 먼저 만료되는 것부터 봅니다. 그 아래에는 구독의 다음 결제일과 만료일이 가까운 순서로 있습니다.

<p align="center">
  <img src='docs/screenshots/popover-models.png' alt='모델 탭의 켜진 모델: 지금 답하는 모델을 표시한 릴레이 둘과 별명 하나, 그 아래 프로바이더마다 계정과 모델' width='560' />
</p>

**앱이 바꾸는 것.** 계정, 모델, 대신 답할 모델은 오픈코덱스의 설정이라 바꾸면 그 오픈코덱스를 쓰는 모든 컴퓨터에 적용됩니다. 쓸 계정 전환, 계정 로그인과 일시 중지, 계정 순서, 모델 켜고 끄기, 새 모델을 꺼진 상태로 추가할지, 모든 컴퓨터에서 Claude 대신 답할 모델이 여기에 해당합니다. 앱은 직접 누를 때만 바꾸고, 바꾼 뒤에는 오픈코덱스에 실제로 저장된 값을 다시 읽어 보여 줍니다.

프로그램을 바꿀 때는 그 프로그램의 설정 파일에서 연결과 모델을 정하는 몇 항목만 고칩니다. 나머지는 한 글자도 바뀌지 않고, 키는 보여주거나 복사하지 않습니다.

**계정마다 브라우저 프로필 하나.** **구독 확인 ↗**을 처음 누르면 ego lite에 그 계정 이름으로 프로필이 생기고, 거기서 한 번만 로그인하면 됩니다. 그다음부터는 같은 제공자의 계정이 여러 개여도 누른 계정의 페이지가 열립니다. ego lite가 없으면 Chrome, Edge, Brave를 쓰고(프로필 이름은 브라우저가 정합니다), 이것도 없으면 평소 링크처럼 엽니다. 앱은 페이지 주소만 넘기고, 비밀번호나 페이지 내용은 보지 않습니다. 오픈코덱스 로그인은 오픈코덱스와 제공자 사이에서 이루어지고, 앱은 붙여넣은 일회용 코드만 전달할 뿐 토큰은 받지 않습니다. 프로필은 브라우저에서 언제든 지워도 되고, 다시 누르면 새로 생깁니다.

## 휴대전화 화면

<p align="center">
  <img src="docs/store/iphone-1-accounts.png" alt="휴대전화 화면: 계정별 할당량 사용량" width="260" />
  &nbsp;&nbsp;
  <img src="docs/store/iphone-2-switch.png" alt="휴대전화 화면: 사용할 계정 바꾸기" width="260" />
</p>

## 시작하기 전에

[오픈코덱스](https://opencodex.me)를 설치하고 거기에 계정을 로그인해 두세요. [macOS·Windows·Linux용 앱](https://github.com/lidge-jun/opencodex/releases/latest)을 받거나, 터미널에서 다음을 실행하면 됩니다.

```bash
npm install -g --allow-scripts=bun @bitkyc08/opencodex
ocx start
```

- **오픈코덱스가 같은 컴퓨터에 있으면** 입력할 것이 없습니다. 오픈코덱스가 그 컴퓨터의 프로그램들을 위해 만들어 둔 키 파일 `~/.opencodex/admin-api-token`을 앱이 필요할 때 읽습니다. 사본을 남기지 않으며, macOS 권한 요청도 나오지 않습니다.
- **오픈코덱스가 다른 컴퓨터에 있으면** 그 주소와, 그 컴퓨터에 있는 같은 파일의 내용이 필요합니다. 이 키로는 그 오픈코덱스의 모든 설정을 바꿀 수 있으므로, 앱은 키를 Mac의 키체인에만 보관하고 파일에는 쓰지 않습니다.

Google Antigravity 계정의 사용량은 그 계정을 쓰는 동안에만 표시됩니다. 쓰지 않는 계정의 사용량을 물으면 구글이 계정을 막을 수 있어, 오픈코덱스가 묻지 않습니다.

## 설치

macOS용 앱은 Gujo에서 설치하며, 업데이트도 Gujo가 맡습니다. 여기에 파일이 있는 마지막 버전은 [0.2.8](https://github.com/dalsoop/opencodex-bar/releases/tag/v0.2.8)이고, 이 버전에는 영어 README의 [Hub API](README.md#for-developers) 항목에 있는 리더를 갖춘 허브가 필요합니다. 다른 시스템에서 최신 버전을 쓰려면 [직접 빌드](README.md#for-developers)하세요.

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

**Gujo에서 설치한 macOS용 앱:** 메뉴 막대 아이콘을 우클릭하고 **업데이트 확인…**을 선택하세요. 브라우저에서 같은 코드를 확인하고 승인하면 자동으로 업데이트를 확인합니다. Gujo가 발급하는 기기 키는 이 상품뿐 아니라 계정 전체에 적용됩니다. 앱은 이 키를 오픈코덱스의 키와 별도로 키체인에 저장합니다. 키를 폐기하려면 **Gujo 업데이트 계정… → 로그아웃**을 선택하세요. GitHub 배포본에는 Gujo 업데이트 기능이 없습니다.

**Windows**에서 SmartScreen 경고가 나오면 **추가 정보 → 실행**을 누르세요.

## 연결하기

처음 실행하면 설정 창이 나타납니다. 같은 컴퓨터에 오픈코덱스가 있으면 **연결 성공**이라고 나오고, 그대로 다음으로 넘어가면 됩니다. 그렇지 않으면 오픈코덱스, 주소, 키 가운데 무엇이 빠졌는지 한 문장으로 알려 줍니다. 오픈코덱스를 켜면 창이 저절로 연결됩니다.

**프롬프트 복사**를 눌러 Claude Code나 Codex에 붙여 넣으면, 에이전트가 대신 설정해 줍니다.

<img src="docs/screenshots/onboarding.png" alt="에이전트 자동 설정 탭과 수동 설정 탭이 있는 설정 창" width="420" />

휴대전화에서는 [리더를 갖춘 허브](README.md#for-developers)의 주소와 Read Key를 **⚙ 설정**에 입력합니다. 이때 `127.0.0.1` 주소는 쓸 수 없습니다.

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
