# 데이터 모델

Firestore를 기본 저장소로 사용한다. 아래 컬렉션은 초기 후보이며, 구현 전에 조회 패턴, 문서 크기, 쓰기 빈도, 비용을 검토해 확정한다.

## 1. 컬렉션 후보

| 컬렉션 | 역할 |
|---|---|
| seasons | 시즌 정보 |
| teams | 구단 정보 (홈 구장 포함) |
| players | 선수 기본 정보 |
| playerAbilities | 선수 능력치 |
| schedules | 경기 일정 |
| games | 경기 일정(공개). 결과·시드·상태는 §7.2의 `gameResults`·`gameRuns`로 분리 |
| gameResults, gameRuns | 공개 시각 이후 결과 / 관리자 전용 실행 상태 (§7.2) |
| gameEvents | 타석 단위 기록 (투구 배열 포함) |
| gameRecords | 경기별 선수 기록 |
| seasonStats | 시즌 누적 선수 기록 |
| standings | 리그 순위 |
| awards | 수상 정보 |
| videos | 영상 제작 및 다운로드 상태 |
| news | 경기 뉴스, 리그 콘텐츠 |

## 2. 원본 원칙

- **MUST** `games`는 경기의 확정 결과를 제공한다.
- **MUST** 투구 기록이 경기 원본 기록이다. 안타, 홈런 같은 이벤트는 투구 기록에서 파생해 집계한다.
- 선수·구단 누적 통계는 경기 기록에서 집계한다.
- 하이라이트는 경기 이벤트를 분석해 생성하는 파생 데이터다.
- 영상은 경기 결과와 하이라이트를 표현하는 파생 산출물이다.

## 3. 투구 기록

저장 단위는 **타석 1건 = 문서 1개**이고, 투구는 문서 안의 배열로 둔다. 시즌 전체 투구 수는 약 8만 건으로 추정한다. 투구마다 문서를 만들면 읽기 비용이 커지기 때문이다.

투구 기록 항목:

| 구분 | 항목 |
|---|---|
| 확정(요청) | 투수, 타자, 날짜, 경기장, 양 팀, 구종, 구속, 투구 위치, 스윙 여부 |
| 투구 결과 | 볼, 스트라이크, 헛스윙, 파울, 인플레이, 몸에 맞는 공 |
| 투구 직전 상황 | 이닝, 초/말, 아웃, 볼카운트, 주자, 점수 |
| 순번 | 경기 내 투구 번호, 타석 번호 |
| 타구 | 번트 여부, 방향, 발사각, 타구 속도, 홈런 비거리(홈런만). 땅볼·뜬공 등 종류는 발사각에서 파생 (§3.2) |
| 수비 | 처리 야수, 호수비 표시, 실책 |
| 타임라인 | `offsetMs` (문자중계 재생용) |
| 재현 | 파생 투구 시드 |

투구 외 이벤트(도루, 견제, 투수 교체 등)는 타석 문서의 별도 이벤트 배열로 기록한다.

### 3.1 구종 (확정)

포심, 투심, 싱커, 커터, 슬라이더(종), 스위퍼(횡슬라이더), 커브, 체인지업, 포크, 너클볼 (10종). 스플리터는 사용하지 않는다.

### 3.2 타구 모델 (확정)

타구는 결과가 아니라 **과정**을 기록한다: `isBunt`(번트 여부), `directionDeg`(방향, 스프레이 각도), `launchAngleDeg`(발사각), `exitSpeedKmh`(타구 속도). 홈런일 때만 `homeRunDistanceM`을 추가한다.

- 땅볼·라인드라이브·뜬공·팝업 분류와 문자중계용 구역(좌·좌중·중·우중·우)은 저장하지 않고 위 값에서 계산한다(파생). 분류 임계값은 확정이다(`decisions.md` 타구 분류 임계값).
- 번트 타구는 `isBunt`로 구분한다. 2스트라이크 후 번트 파울은 삼진이다.
- 번트 자세로 맞이한 투구에는 `buntStance: true`를 기록한다(번트를 대지 않고 지켜본 공 포함). 투구 단독 재현에 필요하다. 번트 타구(`isBunt`)에는 항상 붙는다.
- 타석 도중 도루·폭투·포일·보크는 `events`에 기록하고(`afterPitchNo` = 직전 투구), 도루사 등으로 3아웃이 되면 그 타석은 `INCOMPLETE`다. 미완료 타석의 타자는 다음 공격에 선두 타자로 다시 선다.

### 3.3 타석 결과와 주자 이동 (확정)

결과는 코드 하나가 아니라 **타석 결과 코드 + 주자별 이동(누가, 어디서, 어디로, 왜)** 조합으로 기록한다. 타자도 주자 이동에 포함한다. 이동 사유(강제 진루, 실책, 태그업, 도루, 폭투, 진루 중 아웃, 병살 귀루 실패 등)는 이동마다 기록한다. 이 조합에서 병살, 번트안타, 안타 후 주루사 같은 경우를 표현한다.

- 타석 결과 코드: 삼진, 낫아웃 출루, 볼넷, 고의사구, 몸에 맞는 공, 포수 타격방해, 안타(단타, 내야안타, 2루타, 인정 2루타, 3루타, 홈런, 장내 홈런), 타구 아웃(땅볼, 뜬공, 라인드라이브, 팝아웃, 인필드플라이, 파울 아웃), 땅볼·라인드라이브·뜬공 병살, 삼중살, 희생플라이, 희생번트, 야수선택, 실책 출루, 주자가 타구에 맞음, 타자 방해, 타석 미완료(타석 중 이닝 종료).
- 번트안타 = 단타 또는 내야안타 + `isBunt`. 번트 병살 = 땅볼 병살 + `isBunt`. 안타 후 주루사 = 안타 + 타자 이동 `OUT`.
- 결과 기록에는 아웃 수, 타점, 아웃 처리 순서(예: 6-4-3)를 포함한다.
- 이 목록은 기록으로 표현 가능한 경우의 카탈로그다. 엔진이 모두 생성해야 하는 것은 아니며, 3단계 이후 단계적으로 구현한다.

### 3.4 투구 외 이벤트와 타석 중 투수 교체 (확정)

이벤트 종류:

- 주루: 도루, 도루사, 견제사, 견제 실책, 폭투, 포일, 보크, 무관심 도루, 송구 실책 진루, 주루사, 주자 방해, 수비 방해
- 교체: 투수 교체, 대타, 대주자, 수비 교체, 포지션 변경, 지명타자 소멸
- 기타: 마운드 방문, 부상 중단, 퇴장, 비디오 판독

각 이벤트는 몇 번째 투구 직후에 발생했는지, `offsetMs`, 주체 선수, 교체 대상 선수, 주자 이동, 추가 아웃을 기록한다.

- 타석 도중 투수가 바뀌면 투수 교체 이벤트를 기록하고, 교체 이후 투구에는 투구 단위로 `pitcherId`를 기록한다. 타석 문서의 투수는 타석 시작 시점의 투수다.
- 타석 도중 이닝이 끝나면(도루사, 견제사 등) 그 타석은 `미완료`로 기록한다.

경기장은 기록용 정보로만 두고 경기 결과에는 영향을 주지 않는다. 구장별 보정은 시뮬레이션 검증 이후 필요하면 추가한다.

## 4. 상태 관리

경기 상태와 영상 상태는 별도로 관리한다.

경기 상태: `SCHEDULED`, `SIMULATING`, `COMPLETED`, `FAILED`

영상 상태: `NOT_REQUESTED`, `RENDER_QUEUED`, `RENDERING`, `TEMP_SAVED`, `DOWNLOAD_PENDING`, `DOWNLOADED`, `FAILED`

- **MUST** 각 상태의 의미와 전이 조건을 구현 전에 정의해 이 문서에 추가한다. (아래 §4.1, §4.2에 정의되어 있고 확정됐다.)
- **MUST** 영상 제작 실패는 경기 실패로 처리하지 않는다.
- `DOWNLOADED`는 관리자가 직접 확인한 상태로 처리한다(브라우저가 저장 여부를 확인할 수 없다).
- `RENDERING` 중 탭 종료·새로고침이 일어나면 `FAILED`로 처리한다. 렌더링 중에는 주기적으로 heartbeat를 갱신하고, 일정 시간 갱신이 없으면 자동으로 `FAILED`로 전환한다.
- `TEMP_SAVED`는 렌더한 브라우저에 종속된다. `videos`에 렌더 브라우저 ID를 기록하고, 다른 기기에서는 "재생성 필요"로 표시한다.

### 4.1 경기 상태 전이

| 상태 | 의미 |
|---|---|
| `SCHEDULED` | 일정만 있고 아직 시뮬레이션하지 않음 |
| `SIMULATING` | 시뮬레이션 진행 중. 중복 실행 방지용 잠금 역할 |
| `COMPLETED` | 결과 확정. 일반적인 방법으로 변경·재실행하지 않는다 (종단 상태) |
| `FAILED` | 시뮬레이션 실패. 원인을 기록하고 같은 지점에서 재개 가능 |

| 전이 | 조건 |
|---|---|
| `SCHEDULED` → `SIMULATING` | 주간 일괄 실행이 이 경기를 시작함. 날짜순으로 앞선 경기가 모두 `COMPLETED`일 때만 |
| `SIMULATING` → `COMPLETED` | 시뮬레이션과 정합성 검증이 끝나고 기록이 한 번에 확정됨 |
| `SIMULATING` → `FAILED` | 오류가 발생하거나 일정 시간 갱신이 없어 중단된 것으로 판정됨 |
| `FAILED` → `SIMULATING` | 실패 지점부터 재개. 부분 기록이 있으면 정리한 뒤 중복 없이 다시 시작 |

위에 없는 전이는 모두 금지다. 특히 `SCHEDULED` → `COMPLETED`(건너뛰기), `SIMULATING` → `SIMULATING`(중복 실행), `COMPLETED`에서 나가는 모든 전이를 막는다.

### 4.2 영상 상태 전이

경기가 `COMPLETED`일 때만 영상을 요청할 수 있다. 같은 경기에서 `RENDER_QUEUED`·`RENDERING` 상태가 진행 중이면 새 요청을 받지 않는다(중복 렌더링 방지).

| 상태 | 의미 |
|---|---|
| `NOT_REQUESTED` | 영상 제작을 요청하지 않음 (초기 상태) |
| `RENDER_QUEUED` | 관리자가 제작을 요청했고 렌더링 시작을 기다림 |
| `RENDERING` | 관리자 브라우저에서 렌더링 중. heartbeat를 주기적으로 갱신 |
| `TEMP_SAVED` | 렌더링 완료본이 렌더한 브라우저의 IndexedDB에 임시 보관됨. 다운로드 확인 전 |
| `DOWNLOAD_PENDING` | 다운로드를 시작했고 관리자의 저장 확인을 기다림 |
| `DOWNLOADED` | 관리자가 파일을 직접 확인함. 임시 파일은 정리 대상 |
| `FAILED` | 렌더링·임시 저장·다운로드 중 실패. 경기 결과와 무관 |

| 전이 | 조건 |
|---|---|
| `NOT_REQUESTED` → `RENDER_QUEUED` | 관리자가 제작을 요청함 (경기 `COMPLETED`, 진행 중인 요청 없음) |
| `RENDER_QUEUED` → `RENDERING` | 렌더링 시작 (heartbeat 시작) |
| `RENDER_QUEUED` → `NOT_REQUESTED` | 시작 전에 관리자가 요청을 취소함 |
| `RENDERING` → `TEMP_SAVED` | 렌더링과 IndexedDB 저장까지 성공함. 렌더 브라우저 ID 기록 |
| `RENDERING` → `FAILED` | 렌더링·저장 실패, 탭 종료·새로고침, 또는 heartbeat 갱신 중단 |
| `TEMP_SAVED` → `DOWNLOAD_PENDING` | 관리자가 다운로드를 시작함 (렌더한 브라우저에서만 가능) |
| `TEMP_SAVED` → `RENDER_QUEUED` | 관리자가 재생성을 요청함 (다른 기기에서 "재생성 필요"일 때 등) |
| `TEMP_SAVED` → `FAILED` | 임시 파일이 사라지거나 만료·손상이 감지됨 |
| `DOWNLOAD_PENDING` → `DOWNLOADED` | 관리자가 파일을 재생해 보고 "다운로드 완료"를 확인함 |
| `DOWNLOAD_PENDING` → `TEMP_SAVED` | 다운로드 실패 또는 저장되지 않아 관리자가 재시도를 선택함 |
| `DOWNLOAD_PENDING` → `FAILED` | 임시 파일이 사라져 재시도할 수 없음 |
| `DOWNLOADED` → `RENDER_QUEUED` | 관리자가 명시적으로 재생성을 요청함. 이전 다운로드 기록은 이력으로 남김 |
| `FAILED` → `RENDER_QUEUED` | 관리자가 재시도 또는 재생성을 요청함 |
| `FAILED` → `NOT_REQUESTED` | 관리자가 요청을 초기화함 |

- 렌더링은 반드시 `RENDER_QUEUED`를 거쳐 시작한다. `TEMP_SAVED`에서 `DOWNLOADED`로 바로 가는 전이는 없다(사람 확인 단계 생략 금지).
- heartbeat 만료 시간은 임시값(90초)이며 6단계에서 실제 관리자 PC로 측정한 뒤 조정한다(`decisions.md` 미결정 #16).
- 영상 상태 전이는 경기 상태를 바꾸지 않는다.

## 5. 시즌 종료 후 내보내기

- 시즌 종료 후 투구 기록을 CSV(필요 시 XLSX)로 내보내 백업한다.
- Firestore의 투구 데이터는 유지한다. 영상 재생성, 하이라이트 재추출, 경기 상세 재생에 필요하기 때문이다.
- 내보내기는 관리자 페이지에서 수행한다.

## 6. 보안 규칙

- 관리자만 쓰기 가능하다(Authentication으로 검증).
- 공개 읽기는 `revealAt`이 지난 경기만 허용한다.
- 비용 검토 항목: 경기 상세 조회 시 읽는 문서 수, 순위 갱신 쓰기 횟수, 문자중계 재생 시 읽기 횟수.

## 7. 경기 확정 저장 흐름

엔진(`runGame`)이 만든 `GameResult`를 Firestore에 저장하는 흐름이다. 문서 구조(§7.2), 파생 집계 시점(§7.5), 입력 스냅샷(§7.3 2단계)은 확정됐다(`decisions.md` 확정 결정).

### 7.1 원칙

- **경기 하나가 원자 단위다.** 한 경기의 타석 문서·결과·상태 변경은 한 트랜잭션으로 확정한다. 확정 전에는 어떤 결과 문서도 존재하지 않으므로 "부분 기록"이 생기지 않는다.
- **엔진은 결정론적이다.** 같은 시드·엔진 버전·로스터면 같은 경기가 나온다. 따라서 실패 후 재개는 "같은 시드로 그 경기를 처음부터 다시 돌리는 것"이고 결과가 달라지지 않는다. 시드는 일정 생성 때 정해 저장한다(`deriveSeed(시즌 시드, "game", gameId)`).
- **규모(실측, 100경기 평균):** 경기당 타석 문서 약 79개, 문서 하나 평균 1.6KB(최대 5.4KB), 경기당 약 125KB. 시즌 270경기 기준 쓰기 약 2.1만 건, 저장 약 33MB. 경기 확정 트랜잭션은 문서 약 82개를 쓰므로 Firestore 트랜잭션 한도(쓰기 500건)에 여유가 있다.

### 7.2 문서 구조 (확정)

§1 표의 `games`("최종 결과·시드·엔진 버전·`revealAt`")는 아래 구조로 대체된다. 이유: **보안 규칙은 문서 안의 필드 단위로 읽기를 막을 수 없다.** 일정은 공개 전에도 보여야 하고 결과는 공개 시각 전에 막아야 하므로 문서를 나눈다.

| 문서 | 읽기 | 내용 |
|---|---|---|
| `games/{gameId}` | 공개 | 일정만: 날짜, 순번(`sequenceNo`), 홈·원정, 경기장, `revealAt`. 결과·상태 없음 |
| `gameResults/{gameId}` | `revealAt` 이후 공개 | 점수, 이닝별 득점, 승패, 총 투구 수, 중계 시간, 선발 투수, 등판 투수별 투구 수(`pitching`), `revealAt` |
| `gameEvents/{gameId}_{atBatNo}` | `revealAt` 이후 공개 | 타석 문서(투구 배열, 이벤트, 결과) + `revealAt` 복사본 |
| `gameRuns/{gameId}` | 관리자만 | 상태(§4.1), 시드, 엔진 버전, `runId`, heartbeat, 시도 횟수, 오류, 입력 스냅샷 |
| `seasonRuns/{seasonId}` | 관리자만 | 시즌 시드, 시즌 동결 엔진 버전, `nextSequence` (공개 문서인 `seasons`에 두면 진행 상황이 새어 나감) |

- `gameEvents`는 읽을 때마다 부모 `games`를 `get()`으로 조회하면 읽기 비용이 두 배가 되므로 `revealAt`을 각 타석 문서에 복사해 규칙이 문서 자체만 보게 한다. 확정된 문서라 복사본이 어긋날 일이 없다.
- 공개 전 `games`에는 상태·결과가 없어 "끝났는지"조차 알 수 없다.

### 7.3 실행 흐름 (경기 하나)

| 단계 | 동작 |
|---|---|
| 1. 잠금 | 트랜잭션: `gameRuns`가 `SCHEDULED` 또는 `FAILED`이고 `sequenceNo`가 시즌의 `nextSequence`와 같을 때만 `SIMULATING`으로 바꾸고 새 `runId`, heartbeat, 시도 횟수 +1을 쓴다. 아니면 중단(중복 실행 방지) |
| 2. 입력 | 양 팀 로스터·능력치를 읽는다. 스냅샷을 `gameRuns`에 저장한다(미결정 #19) |
| 3. 실행 | `runGame`을 저장된 시드·`ENGINE_VERSION`으로 실행한다. 메모리에서 끝나므로 중간 쓰기가 없다 |
| 4. 검증 | `validateGame`이 오류를 내면 확정하지 않고 `FAILED`로 기록한다 |
| 5. 확정 | 트랜잭션: `gameRuns.runId`가 내 것이고 `SIMULATING`인지 다시 확인한 뒤 `gameEvents` 약 79개, `gameResults`, `gameRuns`(`COMPLETED`), 시즌 `nextSequence + 1`을 한 번에 쓴다 |
| 6. 실패 | 어느 단계든 예외가 나면 `FAILED`와 오류 메시지·단계를 기록한다. 이미 `COMPLETED`인 경기는 건드리지 않는다 |

- `COMPLETED`에서 나가는 전이는 코드와 보안 규칙 양쪽에서 막는다(CLAUDE.md MUST 4).
- 주간 일괄 실행(월요일 30경기)은 `sequenceNo` 순서대로 위 흐름을 반복한다. 앞 경기가 `FAILED`면 뒤 경기는 시작하지 않는다(날짜순 진행, 실패 지점부터 재개).

### 7.4 중단된 실행 감지

- `SIMULATING` 동안 실행자는 heartbeat를 갱신한다(Cloud Function은 경기 하나가 몇 초 안에 끝나므로 실제로는 거의 필요 없다).
- 만료 시간이 지난 `SIMULATING`은 다음 잠금 시도나 점검 때 `FAILED`로 바꾸고 새 시도를 허용한다. 늦게 돌아온 이전 실행자는 5단계에서 `runId` 불일치로 확정에 실패한다.
- 만료 시간은 `decisions.md` #16(영상 heartbeat)과 별개의 값이며 8단계에서 실측 후 정한다. 임시 값은 5분.

### 7.5 파생 집계 (확정)

순위(`standings`), 경기별 선수 기록(`gameRecords`), 시즌 누적(`seasonStats`)은 `gameEvents`에서 만든 **파생 데이터**다.

- 경기 확정 트랜잭션에 넣지 않고, 확정 뒤 별도 단계로 멱등하게 계산한다(경기 하나당 `aggregatedAt` 표시, 같은 경기를 두 번 집계해도 결과가 같게 "더하기"가 아니라 "다시 계산해서 덮어쓰기"). 집계 실패가 경기 확정을 되돌리지 않는다(영상 실패와 같은 원칙).
- 검토했으나 채택하지 않은 대안: 확정 트랜잭션에 포함하면 항상 일관되지만 트랜잭션이 커지고(쓰기 약 30건 추가) 집계 로직 오류가 경기 확정을 막는다.
- 순위·동률은 이미 구현된 `standings.ts`를 쓴다. 공개 시각 전 순위가 새는 것을 막으려면 순위도 `revealAt` 기준으로 만들어야 한다(하루 5경기가 동시에 공개되므로 날짜 단위로 계산).

### 7.6 보안 규칙 요점

- 관리자 = `admins/{uid}` 문서가 있는 로그인 사용자다(콘솔에서만 등록, 서비스 계정 키 불필요). 구단·선수·일정은 관리자가 클라이언트에서 쓰고, `gameResults`·`gameEvents`·`gameRuns`는 서버(Cloud Function)만 쓴다. 규칙 파일은 `firestore.rules`.
- `gameResults`, `gameEvents`: `request.time >= resource.data.revealAt`일 때만 읽기 허용.
- `gameRuns`: 관리자만 읽기. `COMPLETED` 문서의 갱신·삭제는 규칙으로 거부한다.
- 규칙은 Firebase 에뮬레이터로 시험한다(§7.7).

### 7.7 구현 상태

1. 저장소 인터페이스 `GameStore`(`src/store/types.ts`)와 메모리 구현(`src/store/memoryStore.ts`) — **완료**
2. 경기 하나의 실행 흐름 `runScheduledGame`과 순서대로 일괄 실행하는 `runGamesInOrder`(`src/store/runScheduledGame.ts`) — **완료**. 테스트(`src/store/store.test.ts`): 정상 확정, 저장 시드·스냅샷으로 재현, 순서 위반 거부, 중복 실행 거부, 실패 후 재개가 직접 실행과 같은 결과, 검증 실패 시 미확정, 늦은 실행자 확정 거부, `COMPLETED` 불변, 잘못된 확정 내용 거부, 실패 지점부터 일괄 재개
3. Firestore 구현(`src/server/firestoreStore.ts`, Admin SDK)과 저장된 구단·선수·일정으로 다음 경기들을 확정하는 `runNextGames`(`src/server/runSeason.ts`) — **완료**. 메모리 구현과 같은 시나리오(`src/store/storeScenarios.ts`)를 에뮬레이터에서 통과
4. 보안 규칙(§7.6) — **완료**. 에뮬레이터 시험 `src/server/rules.emu.ts`
5. 실제 프로젝트에서 실행하는 서버(Cloud Function, Blaze 필요)와 파생 집계(§7.5) — 파생 집계는 `src/league/aggregate.ts`·`src/server/aggregateSeason.ts`로 **완료**(`standings` 컬렉션을 따로 두지 않고 `seasonStats` 문서에 순위를 함께 저장), Cloud Function은 **미구현**

에뮬레이터 시험은 `npm run test:emu`(Java 21 이상)로 실행한다. `demo-gbo` 프로젝트를 써서 실제 Firebase에 접속하지 않는다.

- 경기 시드는 `deriveSeed(seasonSeed, "game", gameId)`이며 `seasonSeed`는 첫 실행 때 무작위로 만들어 `seasonRuns`에 저장한다. 실행 문서(`gameRuns`)는 처음 잠글 때 만든다.
- 시즌 진행 문서의 엔진 버전과 실행 중인 엔진 버전이 다르면 경기는 `FAILED`가 된다. 따라서 실제 프로젝트의 `seasonRuns`는 엔진 동결 뒤에 만든다.
- 클라이언트에서 `gameResults`·`gameEvents`를 목록 조회하려면 쿼리에 `revealAt <= 현재` 조건이 있어야 규칙을 통과한다(5단계에서 처리).

## 8. 구단·선수·일정 문서 (2단계 구현)

| 문서 | 읽기 / 쓰기 | 필드 |
|---|---|---|
| `teams/{teamId}` | 공개 / 관리자 | `id`, `name`, `order`, `stadiumName`(미정이면 빈 문자열) |
| `players/{playerId}` | 공개 / 관리자 | `id`, `teamId`, `name`, `throws`·`bats`(`L`/`R`, 스위치 없음, 표시용. 엔진은 쓰지 않음), `kind`; 타자는 `lineupOrder`·`position`, 투수는 `role`(`SP1`~`SP5`, `RP1`~`RP4`, `CL`) |
| `playerAbilities/{playerId}` | 관리자 / 관리자 | `playerId`, `teamId`, `kind`, `abilities`, 투수는 `repertoire` |
| `seasons/{seasonId}` | 공개 / 관리자 | `id`, `name`, `startDate`, `revealTime`(KST), `totalGames` |
| `games/{gameId}` | 공개 / 관리자 | `id`, `seasonId`, `sequenceNo`, `date`, `week`, `slot`, `homeTeamId`, `awayTeamId`, `stadiumId`, `revealAt`(epoch ms) |

- 변환·검증 코드는 `src/league/leagueDocs.ts`, `src/league/seasonDocs.ts`다. `docsToLeague`가 문서에서 엔진 입력(`Team`)을 만든다.
- 선수단 구성은 구단당 19명 고정(타자 9, 선발 5, 불펜 4, 마무리 1)이다. 선수 추가·삭제와 벤치는 엔진이 지원하지 않아 아직 없다.
- 경기 시드는 일정 문서에 두지 않는다. 서버가 `gameRuns`를 만들 때 시즌 시드에서 파생해 저장한다(3단계).

## 9. 공개 화면 읽기 (5단계 일부 구현)

- `/`(날짜별 일정·결과), `/games/{gameId}`(이닝별 득점, 타자·투수 기록). 읽기 코드는 `src/lib/firebase/publicData.ts`다.
- 공개 시각 전 경기는 결과를 요청하지 않는다. 타석 목록은 `gameId`와 `revealAt`(일정 문서의 값)을 함께 조건으로 걸어야 규칙을 통과한다.
- `npm run dev:emu`는 에뮬레이터에 시험 시즌(90경기 확정, 가장 최근 경기일은 중계 중)을 넣고 개발 서버를 띄운다. 실제 프로젝트를 읽지 않으며 관리자 로그인은 되지 않는다.
- 문자중계: `src/broadcast/replay.ts`가 타석 기록을 `offsetMs` 순서의 장면으로 바꾸고, 화면은 `now - revealAt`까지의 장면만 보여 준다. 투구 직전 카운트·아웃·주자·점수가 기록과 일치하는지 `replay.test.ts`로 검증한다.
- 중계가 끝나기 전(`revealAt + durationMs`)에는 목록과 상세에서 최종 점수·기록을 숨긴다. 데이터는 공개 시각에 읽을 수 있게 되므로 화면 차원의 스포일러 방지다.
- 시각은 방문자 PC 시계를 쓴다.
- 순위(`/standings`)·기록실(`/records`)은 `seasonStats` 가운데 읽기 허용된 가장 최근 문서 하나를 읽는다. `gameRecords`·`seasonStats`의 `revealAt`은 **문자중계가 끝나는 시각**이다. 기록실은 선수 이름 때문에 `players` 전체도 읽는다.
- 집계(`src/server/aggregateSeason.ts`)는 `runNextGames` 뒤에 실행하며, 아직 `gameRecords`가 없는 경기를 모두 처리한 뒤 날짜별 `seasonStats`를 원본에서 다시 계산해 덮어쓴다. 실패는 `aggregationError`로 돌려주며 경기 확정은 유지한다.
- 기록실의 규정 타석(팀 경기 × 3.1)·규정 이닝(팀 경기 × 1)은 임시 기준이다. 자책점 구분이 없어 평균자책점 대신 9이닝당 실점을 보여 준다.
- 구단(`/teams`, `/teams/{teamId}`)·선수(`/players/{playerId}`) 페이지는 같은 `seasonStats`와 구단·선수 문서를 읽는다. 능력치는 관리자 전용이라 보여 주지 않는다. 선수의 경기별 기록은 아직 없다.

