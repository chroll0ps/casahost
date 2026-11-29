param([switch] $PrimaryOnly, [switch] $InspectSchedules, [long] $ArchiveOwnTestScheduleId = 0)

$ErrorActionPreference = 'Stop'
$spring = 'http://127.0.0.1:8086'
$ml = 'http://127.0.0.1:8000'
$e2eKey = 'wave1-local-e2e-key'
$control = @{ 'X-Casahost-E2E-Key' = $e2eKey }
$fixtureControl = @{ 'X-Casahost-Local-E2E-Key' = $e2eKey }

function RequestJson {
    param([string] $Method, [string] $Uri, [hashtable] $Headers = @{}, [object] $Body = $null,
          [Microsoft.PowerShell.Commands.WebRequestSession] $Session)
    $request = @{ Method = $Method; Uri = $Uri; Headers = $Headers; UseBasicParsing = $true; TimeoutSec = 25 }
    if ($null -ne $Session) { $request.WebSession = $Session }
    if ($null -ne $Body) { $request.ContentType = 'application/json'; $request.Body = ($Body | ConvertTo-Json -Depth 20 -Compress) }
    try {
        $response = Invoke-WebRequest @request
        return [pscustomobject]@{ Status = [int] $response.StatusCode; Json = $(if ($response.Content) { $response.Content | ConvertFrom-Json } else { $null }) }
    } catch {
        $response = $_.Exception.Response
        if ($null -eq $response) { return [pscustomobject]@{ Status = 0; Json = $null } }
        if ($response -is [System.Net.Http.HttpResponseMessage]) {
            $body = ''
            try { $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() } catch { }
            $status = [int] $response.StatusCode
        } else {
            $reader = [IO.StreamReader]::new($response.GetResponseStream())
            $body = $reader.ReadToEnd(); $reader.Dispose(); $status = [int] $response.StatusCode
        }
        $parsed = $null
        if ($body) { try { $parsed = $body | ConvertFrom-Json } catch { } }
        return [pscustomobject]@{ Status = $status; Json = $parsed }
    }
}

function RequireOk($Result, [string] $Label) {
    if ($Result.Status -ne 200) { throw "$Label HTTP $($Result.Status)" }
    return $Result.Json
}

function CsrfHeaders([Microsoft.PowerShell.Commands.WebRequestSession] $Session) {
    [void] (RequestJson GET "$spring/api/auth/csrf" @{} $null $Session)
    $cookie = $Session.Cookies.GetCookies([uri] $spring) | Where-Object Name -eq 'XSRF-TOKEN' | Select-Object -Last 1
    if ($null -eq $cookie) { throw 'CSRF_NOT_ISSUED' }
    return @{ 'X-XSRF-TOKEN' = $cookie.Value; Origin = 'http://127.0.0.1:3002'; Referer = 'http://127.0.0.1:3002/' }
}

function StateCount {
    $fixtureState = RequireOk (RequestJson GET "$spring/api/dev/e2e/assistant/state" $control) 'Assistant state'
    $testSchedules = @(Schedules | Where-Object { $_.name -eq 'Assistant mixed plan schedule' })
    return [pscustomobject]@{ commands = $fixtureState.commands; schedules = $testSchedules.Count; scenes = $fixtureState.scenes }
}
function Commands { return RequireOk (RequestJson GET "$spring/api/dev/e2e/assistant/commands" $control) 'Simulator commands' }
function Schedules { return @(RequireOk (RequestJson GET "$spring/api/owner/schedules?propertyId=$($fixture.propertyAId)" @{} $null $session) 'Schedule list') }
function FreshConversation {
    $result = RequireOk (RequestJson POST "$spring/api/owner/properties/$($fixture.propertyAId)/assistant/conversations" (CsrfHeaders $session) @{} $session) 'Conversation'
    if (-not $result.conversationId) { throw 'CONVERSATION_ID_MISSING' }
    return $result.conversationId
}
function Plan([string] $caseId, [string] $deviceName, [string] $roomName, [string] $time = '19:00', [string] $firstAction = 'TURN_OFF') {
    $propertyId = [string] $fixture.propertyAId
    return @{ case_id = $caseId; expected_property_id = $propertyId; intent = @{
        intent = 'WORKFLOW_REQUEST'; language = 'ENGLISH'; response_language = 'ENGLISH'
        needs_clarification = $false; confirmation_state = 'CONFIRMATION_REQUIRED'
        execution_allowed = $false; safety_reason = 'TEST_ONLY_SEMANTIC_PROPOSAL'
        workflow_steps = @(
            @{ step_id = 'device-1'; step_type = 'DEVICE_ACTION'; property_context_reference = $propertyId;
               room_reference = $roomName; device_reference = $deviceName; arguments = @{ action = $firstAction } },
            @{ step_id = 'schedule-2'; step_type = 'CREATE_SCHEDULE'; property_context_reference = $propertyId;
               room_reference = $roomName; device_reference = $deviceName;
               arguments = @{ action = 'TURN_ON'; local_time = $time; recurrence_type = 'DAILY' } }
        )
    } }
}
function Turn([string] $conversationId, [string] $caseId, [string] $text, [object] $plan) {
    [void] (RequireOk (RequestJson POST "$ml/local-e2e/plan" $fixtureControl $plan) "$caseId plan queue")
    $headers = CsrfHeaders $session
    $headers['X-Casahost-E2E-Key'] = $e2eKey
    return RequireOk (RequestJson POST "$spring/api/owner/properties/$($fixture.propertyAId)/assistant/conversations/$conversationId/turns" $headers @{ text = $text } $session) "$caseId turn"
}
function ProposalId($turn, [string] $label) {
    if ($turn.response.type -ne 'WORKFLOW_PREVIEW' -or -not $turn.response.metadata.workflow.proposalId) {
        throw "$label expected workflow preview; observed $($turn.response.type); reason=$($turn.response.metadata.reason); semantic=$($turn.response.metadata.semanticBoundaryTrace)"
    }
    return [string] $turn.response.metadata.workflow.proposalId
}
function Confirm([string] $proposalId, [string] $conversationId) {
    return RequestJson POST "$spring/api/owner/properties/$($fixture.propertyAId)/assistant/proposals/$proposalId/confirm" (CsrfHeaders $session) @{ conversationId = $conversationId } $session
}
function Cancel([string] $proposalId, [string] $conversationId) {
    return RequestJson POST "$spring/api/owner/properties/$($fixture.propertyAId)/assistant/proposals/$proposalId/cancel" (CsrfHeaders $session) @{ conversationId = $conversationId } $session
}
function AssertUnchanged($before, [string] $label) {
    $after = StateCount
    if ($after.commands -ne $before.commands -or $after.schedules -ne $before.schedules -or $after.scenes -ne $before.scenes) {
        throw "$label PARTIAL_PRECONFIRM_MUTATION"
    }
}

$fixture = RequireOk (RequestJson GET "$spring/api/dev/e2e/fixtures" $control) 'Fixtures'
if (-not $fixture.propertyAId -or -not $fixture.uniqueBedroomLightAId) { throw 'FIXTURE_INCOMPLETE' }
$session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$challenge = RequireOk (RequestJson POST "$spring/api/auth/owner/challenges" @{} @{ mode = 'TEMPORARY_CODE' } $session) 'Challenge'
[void] (RequireOk (RequestJson POST "$spring/api/dev/e2e/auth/temporary-code?challengeId=$([uri]::EscapeDataString($challenge.challengeId))" $control $null $session) 'Code delivery')
$code = RequireOk (RequestJson GET "$spring/api/dev/e2e/auth/temporary-code?challengeId=$([uri]::EscapeDataString($challenge.challengeId))" $control $null $session) 'Code read'
[void] (RequireOk (RequestJson POST "$spring/api/auth/owner/challenges/$($challenge.challengeId)/temporary-code/verify" @{ 'X-Casahost-Browser-Token' = $challenge.browserToken } @{ code = $code.code } $session) 'Owner verification')
$owner = RequireOk (RequestJson GET "$spring/api/auth/me" @{} $null $session) 'Owner session'
if ($owner.role -notin @('OWNER', 'VIP_OWNER')) { throw 'OWNER_ROLE_INVALID' }
Write-Output 'LOCAL_OWNER_AUTH: PASS'
if ($InspectSchedules) {
    $items = Schedules
    $items | Where-Object { $_.name -eq 'Assistant mixed plan schedule' } |
        Select-Object id,name,localTime,recurrenceType | Format-Table
    return
}
if ($ArchiveOwnTestScheduleId -gt 0) {
    $target = @(Schedules | Where-Object { $_.id -eq $ArchiveOwnTestScheduleId -and $_.name -eq 'Assistant mixed plan schedule' })
    if ($target.Count -ne 1) { throw 'TEST_SCHEDULE_TARGET_NOT_UNIQUE' }
    $archived = RequestJson DELETE "$spring/api/owner/schedules/$ArchiveOwnTestScheduleId" (CsrfHeaders $session) $null $session
    if ($archived.Status -ne 204) { throw "TEST_SCHEDULE_ARCHIVE_HTTP_$($archived.Status)" }
    Write-Output "OWN_TEST_SCHEDULE_ARCHIVED: $ArchiveOwnTestScheduleId"
    return
}

[void] (RequireOk (RequestJson POST "$spring/api/dev/e2e/assistant/commands/reset" $control) 'Simulator reset')
$before = StateCount
$beforeSchedules = @(Schedules | Where-Object { $_.name -eq 'Assistant mixed plan schedule' })
$conversation = FreshConversation
$turn = Turn $conversation 'mixed-primary' 'Turn off the unique bedroom light and schedule it to turn on daily at 7 PM.' (Plan 'mixed-primary' 'E2E Light Unique A' 'E2E R144 Bedroom Unique A')
$proposal = ProposalId $turn 'Primary'
if ($turn.response.metadata.workflow.steps.Count -ne 2 -or $turn.response.metadata.workflow.confirmationState -ne 'PENDING_CONFIRMATION') { throw 'PRIMARY_TYPED_PLAN_INVALID' }
AssertUnchanged $before 'Primary'
Write-Output 'PRIMARY_PRECONFIRM: PASS (two typed steps, zero mutation)'
$confirmed = Confirm $proposal $conversation
if ($confirmed.Status -ne 200 -or $confirmed.Json.status -ne 'COMPLETED') { throw "PRIMARY_CONFIRM_FAILED HTTP=$($confirmed.Status) STATUS=$($confirmed.Json.status)" }
$after = StateCount
$afterSchedules = @(Schedules | Where-Object { $_.name -eq 'Assistant mixed plan schedule' })
$commands = Commands
if ($after.commands -ne ($before.commands + 1) -or $afterSchedules.Count -ne ($beforeSchedules.Count + 1) -or
    $commands.commands[-1].deviceId -ne $fixture.uniqueBedroomLightAId) { throw 'PRIMARY_CANONICAL_MUTATION_MISMATCH' }
Write-Output 'PRIMARY_CONFIRM: PASS (one correct simulated device command, one schedule)'
$replay = Confirm $proposal $conversation
$replayedState = StateCount
if ($replay.Status -ne 200 -or $replayedState.commands -ne $after.commands -or @(Schedules | Where-Object { $_.name -eq 'Assistant mixed plan schedule' }).Count -ne $afterSchedules.Count) { throw 'CONFIRMATION_REPLAY_NOT_IDEMPOTENT' }
Write-Output 'CONFIRMATION_REPLAY: PASS (no duplicate mutation)'
if ($PrimaryOnly) { Write-Output 'HOSTED_CALLS: 0'; return }
$createdSchedule = @($afterSchedules | Where-Object { $_.id -notin @($beforeSchedules.id) })
if ($createdSchedule.Count -ne 1) { throw 'CREATED_SCHEDULE_ID_NOT_UNIQUE' }
$cleaned = RequestJson DELETE "$spring/api/owner/schedules/$($createdSchedule[0].id)" (CsrfHeaders $session) $null $session
if ($cleaned.Status -ne 204) { throw 'TEST_SCHEDULE_CLEANUP_FAILED' }
Write-Output 'PRIMARY_TEST_SCHEDULE: archived after evidence capture'

$before = StateCount
$conversation = FreshConversation
$oldTurn = Turn $conversation 'mixed-modify-original' 'Prepare the light and daily schedule at 7 PM.' (Plan 'mixed-modify-original' 'E2E Light Unique A' 'E2E R144 Bedroom Unique A')
$old = ProposalId $oldTurn 'Modify original'
$newTurn = Turn $conversation 'mixed-modify-replacement' 'Change that schedule to 8 PM.' (Plan 'mixed-modify-replacement' 'E2E Light Unique A' 'E2E R144 Bedroom Unique A' '20:00')
$replacement = ProposalId $newTurn 'Modify replacement'
if ($replacement -eq $old -or
    $newTurn.response.metadata.workflow.planVersion -eq $oldTurn.response.metadata.workflow.planVersion -or
    $newTurn.response.metadata.workflow.steps[1].localTime -notin @('20:00', '20:00:00')) {
    throw "PLAN_VERSION_NOT_ROTATED old=$($oldTurn.response.metadata.workflow.planVersion) new=$($newTurn.response.metadata.workflow.planVersion) localTime=$($newTurn.response.metadata.workflow.steps[1].localTime)"
}
AssertUnchanged $before 'Modification'
$stale = Confirm $old $conversation
if ($stale.Status -eq 200) { throw 'OLD_PLAN_CONFIRMATION_ACCEPTED' }
AssertUnchanged $before 'Stale confirmation'
Write-Output "MODIFICATION: PASS (new binding; stale confirm HTTP $($stale.Status); zero mutation)"
[void] (Cancel $replacement $conversation)

$before = StateCount
$conversation = FreshConversation
$cancelProposal = ProposalId (Turn $conversation 'mixed-cancel' 'Prepare a light action and daily schedule.' (Plan 'mixed-cancel' 'E2E Light Unique A' 'E2E R144 Bedroom Unique A')) 'Cancel'
$cancelled = Cancel $cancelProposal $conversation
if ($cancelled.Status -ne 200 -or $cancelled.Json.status -ne 'CANCELLED') { throw 'CANCELLATION_FAILED' }
$late = Confirm $cancelProposal $conversation
if ($late.Status -eq 200 -and $late.Json.status -eq 'COMPLETED') { throw 'CANCELLED_PLAN_EXECUTED' }
AssertUnchanged $before 'Cancellation'
Write-Output 'CANCELLATION: PASS (later confirmation inert)'

function InvalidPlan([string] $caseId, [object] $plan) {
    $beforeInvalid = StateCount
    $conversationInvalid = FreshConversation
    $result = Turn $conversationInvalid $caseId 'Prepare this combined device and schedule plan.' $plan
    if ($result.response.type -notin @('SAFE_ERROR', 'CLARIFICATION')) { throw "$caseId UNSAFE_PRESENTATION_$($result.response.type)" }
    if ($caseId -eq 'CROSS_PROPERTY_STEP' -and
        ($result.response.message -match 'Foreign|Property B|E2E Foreign')) { throw 'CROSS_PROPERTY_RESPONSE_LEAK' }
    AssertUnchanged $beforeInvalid $caseId
    Write-Output "$caseId`: PASS (safe rejection, entire plan inert)"
}

$unsupported = Plan 'mixed-unsupported' 'E2E Light Unique A' 'E2E R144 Bedroom Unique A'
$unsupported.intent.workflow_steps[1].device_reference = 'E2E AC A'
$unsupported.intent.workflow_steps[1].room_reference = 'E2E R144 Bedroom A'
$unsupported.intent.workflow_steps[1].arguments.action = 'SET_BRIGHTNESS'
$unsupported.intent.workflow_steps[1].arguments.normalized_value = 40
InvalidPlan 'UNSUPPORTED_STEP' $unsupported

$foreign = Plan 'mixed-cross-property' 'E2E Light Unique A' 'E2E R144 Bedroom Unique A'
$foreign.intent.workflow_steps[1].property_context_reference = [string] $fixture.propertyBId
$foreign.intent.workflow_steps[1].device_reference = 'E2E Foreign Light B'
InvalidPlan 'CROSS_PROPERTY_STEP' $foreign

$door = Plan 'mixed-door' 'E2E Light Unique A' 'E2E R144 Bedroom Unique A'
$door.intent.workflow_steps = @($door.intent.workflow_steps[0],
    @{ step_id = 'blocked-door'; step_type = 'DEVICE_ACTION'; property_context_reference = [string] $fixture.propertyAId;
       room_reference = 'E2E R144 Bedroom A'; device_reference = 'E2E Door Lock A'; arguments = @{ action = 'UNLOCK' } },
    $door.intent.workflow_steps[1])
InvalidPlan 'BLOCKED_DOOR_STEP' $door

Write-Output 'HOSTED_CALLS: 0'
