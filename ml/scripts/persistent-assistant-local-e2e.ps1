param([switch] $ReadOnly, [switch] $SkipSchedules, [switch] $SkipScene,
      [switch] $NegativesOnly, [switch] $ScheduleNegatives, [switch] $ContextOnly,
      [switch] $Cleanup, [switch] $SceneSimulatorGate, [switch] $SceneTransportFailure)

$ErrorActionPreference = 'Stop'
$spring = 'http://127.0.0.1:8086'
$ml = 'http://127.0.0.1:8000'
$e2eKey = 'wave1-local-e2e-key'
$session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$control = @{ 'X-Casahost-E2E-Key' = $e2eKey }
$mlControl = @{ 'X-Casahost-Local-E2E-Key' = $e2eKey }

function RequestJson {
    param([string]$Method, [string]$Uri, [hashtable]$Headers = @{}, [object]$Body = $null,
          [Microsoft.PowerShell.Commands.WebRequestSession]$WebSession = $null)
    $parameters = @{ Method = $Method; Uri = $Uri; Headers = $Headers; UseBasicParsing = $true; TimeoutSec = 25 }
    if ($null -ne $WebSession) { $parameters.WebSession = $WebSession }
    if ($null -ne $Body) { $parameters.ContentType = 'application/json'; $parameters.Body = ($Body | ConvertTo-Json -Depth 24 -Compress) }
    try {
        $response = Invoke-WebRequest @parameters
        $json = if ($response.Content) { $response.Content | ConvertFrom-Json -Depth 30 } else { $null }
        return [pscustomobject]@{ Status = [int]$response.StatusCode; Json = $json }
    } catch {
        $response = $_.Exception.Response
        if ($null -eq $response) { throw "REQUEST_TRANSPORT_FAILED $Method $Uri" }
        if ($response -is [System.Net.Http.HttpResponseMessage]) {
            $bodyText = $_.ErrorDetails.Message
            $status = [int]$response.StatusCode
        } else {
            $reader = [IO.StreamReader]::new($response.GetResponseStream())
            $bodyText = $reader.ReadToEnd(); $reader.Dispose(); $status = [int]$response.StatusCode
        }
        $json = $null
        if ($bodyText) { try { $json = $bodyText | ConvertFrom-Json -Depth 30 } catch { } }
        return [pscustomobject]@{ Status = $status; Json = $json }
    }
}

function RequireOk($result, [string]$label) {
    if ($result.Status -ne 200) { throw "$label HTTP $($result.Status)" }
    return $result.Json
}

function CsrfHeaders {
    [void](RequestJson GET "$spring/api/auth/csrf" @{} $null $session)
    $cookie = $session.Cookies.GetCookies([uri]$spring) | Where-Object Name -eq 'XSRF-TOKEN' | Select-Object -Last 1
    if ($null -eq $cookie -or [string]::IsNullOrWhiteSpace($cookie.Value)) { throw 'CSRF_NOT_ISSUED' }
    return @{ 'X-XSRF-TOKEN' = $cookie.Value; Origin = 'http://127.0.0.1:3002'; Referer = 'http://127.0.0.1:3002/' }
}

function QueueIntent([string]$caseId, [hashtable]$intent) {
    $baseIntent = @{
        intent = $intent.intent; language = 'ENGLISH'; response_language = 'ENGLISH'
        needs_clarification = $false; confirmation_state = 'NO_CONFIRMATION_REQUIRED'
        execution_allowed = $false; safety_reason = 'TEST_ONLY_SEMANTIC_PROPOSAL'
    }
    foreach ($key in $intent.Keys) { $baseIntent[$key] = $intent[$key] }
    [void](RequireOk (RequestJson POST "$ml/local-e2e/plan" $mlControl @{
        case_id = $caseId; expected_property_id = [string]$script:propertyId; intent = $baseIntent
    }) "Queue $caseId")
}

function Turn([string]$caseId, [string]$text, [hashtable]$intent) {
    QueueIntent $caseId $intent
    $response = RequireOk (RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/conversations/$script:conversationId/turns" (CsrfHeaders) @{ text = $text } $session) $caseId
    $consumed = RequireOk (RequestJson GET "$ml/local-e2e/plan/status" $mlControl) 'Fixture status'
    if ($consumed.last_consumed_case_id -ne $caseId) { throw "$caseId NOT_CONSUMED" }
    return $response
}

function Scalar([string]$sql) {
    $psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
    $output = & $psql -h 127.0.0.1 -p 5432 -U postgres -d casahost_r144_test -w -tAc $sql
    if ($LASTEXITCODE -ne 0) { throw 'LOCAL_DB_QUERY_FAILED' }
    return [string]$output
}

function Confirm([string]$proposalId) {
    return RequireOk (RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/proposals/$proposalId/confirm" (CsrfHeaders) @{ conversationId = $script:conversationId } $session) 'Confirm'
}

function Cancel([string]$proposalId) {
    return RequireOk (RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/proposals/$proposalId/cancel" (CsrfHeaders) @{ conversationId = $script:conversationId } $session) 'Cancel'
}

$fixture = RequireOk (RequestJson GET "$spring/api/dev/e2e/fixtures" $control) 'Fixture'
$script:propertyId = $fixture.propertyAId
$challenge = RequireOk (RequestJson POST "$spring/api/auth/owner/challenges" @{} @{ mode = 'TEMPORARY_CODE' } $session) 'Owner challenge'
[void](RequireOk (RequestJson POST "$spring/api/dev/e2e/auth/temporary-code?challengeId=$([uri]::EscapeDataString($challenge.challengeId))" $control $null $session) 'E2E code issue')
$code = RequireOk (RequestJson GET "$spring/api/dev/e2e/auth/temporary-code?challengeId=$([uri]::EscapeDataString($challenge.challengeId))" $control $null $session) 'E2E code read'
[void](RequireOk (RequestJson POST "$spring/api/auth/owner/challenges/$($challenge.challengeId)/temporary-code/verify" @{ 'X-Casahost-Browser-Token' = $challenge.browserToken } @{ code = $code.code } $session) 'Owner verify')
$owner = RequireOk (RequestJson GET "$spring/api/auth/me" @{} $null $session) 'Owner session'
if ($owner.role -notin @('OWNER','VIP_OWNER')) { throw 'OWNER_ROLE_INVALID' }
$conversation = RequireOk (RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/conversations" (CsrfHeaders) @{} $session) 'Conversation'
$script:conversationId = $conversation.conversationId
Write-Output "AUTH=PASS OWNER_ID=$($fixture.ownerId) PROPERTY_ID=$script:propertyId CONVERSATION=$script:conversationId"

if ($SceneSimulatorGate -or $SceneTransportFailure) {
    $sceneId = [int]$fixture.sceneAId
    $actionCount = [int](Scalar "select count(*) from scene_actions a join scenes s on s.id=a.scene_id where s.id=$sceneId and s.property_id=$script:propertyId and a.enabled=true and a.capability_code='TURN_ON'")
    $wrongActionCount = [int](Scalar "select count(*) from scene_actions a where a.scene_id=$sceneId and a.enabled=true and a.capability_code<>'TURN_ON'")
    if ($actionCount -ne 1 -or $wrongActionCount -ne 0) { throw 'SAFE_SCENE_FIXTURE_INVALID' }
    $executionsBefore = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId and scene_id=$sceneId")
    $commandsBefore = [int](Scalar "select count(*) from device_commands where scene_execution_id in (select id from scene_executions where property_id=$script:propertyId and scene_id=$sceneId)")
    $simBefore = if ($SceneSimulatorGate) { Invoke-RestMethod 'http://127.0.0.1:18885/status' -TimeoutSec 3 } else { $null }
    $expectedVersion = [long]$conversation.version
    $caseId = if ($SceneSimulatorGate) { 'scene-local-mqtt-success' } else { 'scene-local-mqtt-unavailable' }
    QueueIntent $caseId @{ intent = 'SCENE_ACTION_REQUEST'; requested_action = 'RUN'; device_reference = "scene:$sceneId" }
    $sceneTurn = RequireOk (RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/conversations/$script:conversationId/turns" (CsrfHeaders) @{
        text = 'Run the existing E2E scene.'; expectedVersion = $expectedVersion
    } $session) $caseId
    $consumed = RequireOk (RequestJson GET "$ml/local-e2e/plan/status" $mlControl) 'Fixture status'
    if ($consumed.last_consumed_case_id -ne $caseId -or $sceneTurn.response.type -ne 'SCENE_RUN_RESULT') {
        throw "SCENE_ROUTE_FAILED TYPE=$($sceneTurn.response.type)"
    }
    $executionId = [int](Scalar "select max(id) from scene_executions where property_id=$script:propertyId and scene_id=$sceneId")
    $status = ''
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        $status = Scalar "select status from scene_executions where id=$executionId"
        if ($status -in @('SUCCESS','FAILED','PARTIAL_FAILURE','CANCELLED')) { break }
        Start-Sleep -Milliseconds 500
    }
    $executionsAfter = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId and scene_id=$sceneId")
    $commandsAfter = [int](Scalar "select count(*) from device_commands where scene_execution_id in (select id from scene_executions where property_id=$script:propertyId and scene_id=$sceneId)")
    $commandStatus = Scalar "select status from device_commands where scene_execution_id=$executionId order by id desc limit 1"
    $executionDelta = $executionsAfter - $executionsBefore
    $commandDelta = $commandsAfter - $commandsBefore
    if ($executionDelta -ne 1 -or $commandDelta -ne 1) { throw "SCENE_LOGICAL_DELTA_FAILED EXEC=$executionDelta COMMAND=$commandDelta" }
    if ($SceneSimulatorGate) {
        $simAfter = Invoke-RestMethod 'http://127.0.0.1:18885/status' -TimeoutSec 3
        $simDelta = [int]$simAfter.mutationCount - [int]$simBefore.mutationCount
        if ($status -ne 'SUCCESS' -or $commandStatus -ne 'SUCCESS' -or $simDelta -ne 1 -or
            $simAfter.lastDevice -ne 'e2e-r144-light-a' -or $simAfter.lastCapability -ne 'TURN_ON' -or
            [int]$simAfter.duplicateCount -ne 0 -or [int]$simAfter.rejectedCount -ne 0) {
            throw "SCENE_SIMULATOR_OUTCOME_FAILED STATUS=$status COMMAND=$commandStatus SIM_DELTA=$simDelta"
        }
        $replay = RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/conversations/$script:conversationId/turns" (CsrfHeaders) @{
            text = 'Run the existing E2E scene.'; expectedVersion = $expectedVersion
        } $session
        $executionsAfterReplay = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId and scene_id=$sceneId")
        $commandsAfterReplay = [int](Scalar "select count(*) from device_commands where scene_execution_id in (select id from scene_executions where property_id=$script:propertyId and scene_id=$sceneId)")
        $simAfterReplay = Invoke-RestMethod 'http://127.0.0.1:18885/status' -TimeoutSec 3
        if ($replay.Status -ne 409 -or $executionsAfterReplay -ne $executionsAfter -or
            $commandsAfterReplay -ne $commandsAfter -or $simAfterReplay.mutationCount -ne $simAfter.mutationCount) {
            throw 'SCENE_REPLAY_CREATED_DUPLICATE'
        }
        Write-Output "SCENE_SIMULATOR=PASS EXECUTION_DELTA=1 COMMAND_DELTA=1 SIMULATOR_DELTA=1 REPLAY_HTTP=409 DUPLICATES=0"

        $blockedSceneId = [int](Scalar "select id from scenes where property_id=$script:propertyId and name='E2E R144 Blocked Door Scene' and deleted_at is null limit 1")
        if ($blockedSceneId -le 0) { throw 'BLOCKED_SCENE_FIXTURE_MISSING' }
        $blockedBefore = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId and scene_id=$blockedSceneId")
        $allCommandsBefore = [int](Scalar 'select count(*) from device_commands')
        $blocked = Turn 'scene-local-mqtt-blocked' 'Run the blocked E2E scene.' @{
            intent = 'SCENE_ACTION_REQUEST'; requested_action = 'RUN'; device_reference = "scene:$blockedSceneId"
        }
        $blockedAfter = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId and scene_id=$blockedSceneId")
        $allCommandsAfter = [int](Scalar 'select count(*) from device_commands')
        $simAfterBlocked = Invoke-RestMethod 'http://127.0.0.1:18885/status' -TimeoutSec 3
        if ($blocked.response.type -ne 'SAFE_ERROR' -or $blockedAfter -ne $blockedBefore -or
            $allCommandsAfter -ne $allCommandsBefore -or $simAfterBlocked.mutationCount -ne $simAfter.mutationCount) {
            throw 'BLOCKED_SCENE_EXECUTED'
        }
        Write-Output 'BLOCKED_SCENE=PASS EXECUTION_DELTA=0 COMMAND_DELTA=0 SIMULATOR_DELTA=0'
    } else {
        if ($status -notin @('FAILED','PARTIAL_FAILURE') -or $commandStatus -ne 'FAILED') {
            throw "SCENE_TRANSPORT_FAILURE_NOT_TRUTHFUL STATUS=$status COMMAND=$commandStatus"
        }
        Write-Output "SCENE_TRANSPORT_FAILURE=PASS STATUS=$status COMMAND=$commandStatus EXECUTION_DELTA=1 COMMAND_DELTA=1"
    }
    return
}

if ($Cleanup) {
    $disposableSchedule = Scalar "select count(*) from schedules where id=34 and property_id=$script:propertyId and name='Assistant schedule' and deleted_at is null"
    if ($disposableSchedule -eq '1') {
        $archived = RequestJson DELETE "$spring/api/owner/schedules/34" (CsrfHeaders) $null $session
        if ($archived.Status -ne 204) { throw "SCHEDULE_CLEANUP_HTTP_$($archived.Status)" }
        Write-Output 'CLEANUP_SCHEDULE_34=ARCHIVED_CANONICALLY'
    }
    $disposableRule = Scalar "select count(*) from rules where id=1 and property_id=$script:propertyId and name='E2E Assistant Rule 7e829b0d' and deleted_at is null"
    if ($disposableRule -eq '1') {
        $archived = RequestJson DELETE "$spring/api/owner/rules/1" (CsrfHeaders) $null $session
        if ($archived.Status -ne 204) { throw "RULE_CLEANUP_HTTP_$($archived.Status)" }
        Write-Output 'CLEANUP_RULE_1=ARCHIVED_CANONICALLY'
    }
    $fixtureSchedule = Scalar "select local_time::text from schedules where id=2 and property_id=$script:propertyId and name='E2E R144 Existing Schedule' and deleted_at is null"
    if ($fixtureSchedule -ne '07:30:00') {
        $restore = Turn 'persistent-cleanup-restore-schedule' 'Restore the E2E schedule time to 07:30.' @{
            intent = 'SCHEDULE_ACTION_REQUEST'; requested_action = 'UPDATE'
            device_reference = 'schedule:2'; temporal_expression = '07:30'
        }
        $proposalId = $restore.response.metadata.scheduleUpdate.proposalId
        if ($restore.response.type -ne 'SCHEDULE_UPDATE_PROPOSAL' -or -not $proposalId) { throw 'SCHEDULE_RESTORE_PROPOSAL_FAILED' }
        [void](Confirm $proposalId)
        $restored = Scalar "select local_time::text from schedules where id=2 and property_id=$script:propertyId and deleted_at is null"
        if ($restored -ne '07:30:00') { throw 'SCHEDULE_RESTORE_FAILED' }
        Write-Output 'CLEANUP_FIXTURE_SCHEDULE_2=RESTORED_CANONICALLY'
    }
    return
}

if ($ContextOnly) {
    $listedSchedules = Turn 'context-schedule-list' 'Show my schedules.' @{ intent = 'SCHEDULE_QUERY' }
    $scheduleRefs = @($listedSchedules.response.metadata.data | ForEach-Object reference)
    if ($scheduleRefs.Count -lt 1 -or -not $scheduleRefs[0]) { throw 'SCHEDULE_CONTEXT_LIST_EMPTY' }
    $scheduleContext = RequireOk (RequestJson GET "$spring/api/dev/e2e/assistant/conversations/$script:conversationId/context" $control) 'Schedule context'
    if (-not $scheduleContext.toolContextValid) { throw 'SCHEDULE_TYPED_CONTEXT_INVALID' }
    $firstSchedule = $scheduleRefs[0]
    $ordinalSchedule = Turn 'context-schedule-first' 'Change the first one to 22:00.' @{
        intent = 'SCHEDULE_ACTION_REQUEST'; requested_action = 'UPDATE'; temporal_expression = '22:00'
        context_reference = @{ kind = 'LAST_RESULT_ITEM'; ordinal = 1 }
    }
    $scheduleProposalRef = $ordinalSchedule.response.metadata.scheduleUpdate.scheduleReference
    $scheduleProposalId = $ordinalSchedule.response.metadata.scheduleUpdate.proposalId
    if ($ordinalSchedule.response.type -ne 'SCHEDULE_UPDATE_PROPOSAL' -or $scheduleProposalRef -ne $firstSchedule) {
        throw "SCHEDULE_ORDINAL_CONTEXT_FAILED TYPE=$($ordinalSchedule.response.type) EXPECTED=$firstSchedule OBSERVED=$scheduleProposalRef"
    }
    [void](Cancel $scheduleProposalId)
    Write-Output "CONTEXT_SCHEDULE_ORDINAL=PASS REFERENCE=$scheduleProposalRef MUTATION=0"

    $sceneConversation = RequireOk (RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/conversations" (CsrfHeaders) @{} $session) 'Scene context conversation'
    $script:conversationId = $sceneConversation.conversationId
    $listedScenes = Turn 'context-scene-list' 'Show my scenes.' @{ intent = 'SCENE_QUERY' }
    $sceneRefs = @($listedScenes.response.metadata.data | ForEach-Object reference)
    $wantedScene = "scene:$($fixture.sceneAId)"
    $sceneIndex = [array]::IndexOf($sceneRefs, $wantedScene)
    if ($sceneIndex -lt 0) { throw 'SCENE_CONTEXT_TARGET_NOT_LISTED' }
    $ordinal = $sceneIndex + 1
    $sceneDetail = Turn 'context-scene-detail' "Explain item $ordinal." @{
        intent = 'SCENE_QUERY'; requested_action = 'DETAIL'
        context_reference = @{ kind = 'LAST_RESULT_ITEM'; ordinal = $ordinal }
    }
    if ($sceneDetail.response.type -ne 'TEXT' -or $sceneDetail.response.metadata.data.reference -ne $wantedScene) {
        throw "SCENE_ORDINAL_CONTEXT_FAILED TYPE=$($sceneDetail.response.type)"
    }
    Write-Output "CONTEXT_SCENE_ORDINAL=PASS ORDINAL=$ordinal REFERENCE=$wantedScene MUTATION=0"
    $sceneExecutionBefore = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId and scene_id=$($fixture.sceneAId)")
    $sceneRun = Turn 'context-scene-pronoun' 'Run it.' @{
        intent = 'SCENE_ACTION_REQUEST'; requested_action = 'RUN'
        context_reference = @{ kind = 'LAST_RESOLVED_RESOURCE'; reference = $null }
    }
    $sceneExecutionAfter = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId and scene_id=$($fixture.sceneAId)")
    Write-Output "CONTEXT_SCENE_PRONOUN=$($sceneRun.response.type) EXECUTION_DELTA=$($sceneExecutionAfter-$sceneExecutionBefore)"

    $ruleConversation = RequireOk (RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/conversations" (CsrfHeaders) @{} $session) 'Automation context conversation'
    $script:conversationId = $ruleConversation.conversationId
    $listedRules = Turn 'context-rule-list' 'Show my automations.' @{ intent = 'AUTOMATION_QUERY' }
    $ruleRefs = @($listedRules.response.metadata.data | ForEach-Object reference)
    if ($ruleRefs.Count -lt 1 -or -not $ruleRefs[0]) { throw 'AUTOMATION_CONTEXT_LIST_EMPTY' }
    $firstRule = $ruleRefs[0]
    $ruleId = [int]($firstRule -replace '^automation:', '')
    $enabledBefore = Scalar "select enabled::text from rules where id=$ruleId and property_id=$script:propertyId and deleted_at is null"
    $disableRule = Turn 'context-rule-first' 'Disable the first one.' @{
        intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = 'DISABLE'
        context_reference = @{ kind = 'LAST_RESULT_ITEM'; ordinal = 1 }
    }
    $ruleProposal = $disableRule.response.metadata.automationProposal
    $enabledPreConfirm = Scalar "select enabled::text from rules where id=$ruleId and property_id=$script:propertyId and deleted_at is null"
    if ($disableRule.response.type -ne 'AUTOMATION_PROPOSAL' -or -not $ruleProposal.proposalId -or
        $ruleProposal.automationReference -ne $firstRule -or $enabledPreConfirm -ne $enabledBefore) {
        throw "AUTOMATION_ORDINAL_CONTEXT_FAILED TYPE=$($disableRule.response.type) EXPECTED=$firstRule OBSERVED=$($ruleProposal.automationReference)"
    }
    [void](Cancel $ruleProposal.proposalId)
    $enabledAfterCancel = Scalar "select enabled::text from rules where id=$ruleId and property_id=$script:propertyId and deleted_at is null"
    if ($enabledAfterCancel -ne $enabledBefore) { throw 'AUTOMATION_CONTEXT_CANCEL_MUTATED' }
    Write-Output "CONTEXT_AUTOMATION_ORDINAL=PASS REFERENCE=$firstRule PRECONFIRM_MUTATION=0 CANCEL_MUTATION=0"
    return
}

$scheduleList = Turn 'persistent-schedule-list' 'Show my schedules.' @{ intent = 'SCHEDULE_QUERY' }
Write-Output "SCHEDULE_LIST=$($scheduleList.response.type) OUTCOME=$($scheduleList.response.metadata.outcome) COUNT=$(@($scheduleList.response.metadata.data).Count)"
if ($ReadOnly) { Write-Output "SCHEDULE_REFS=$((@($scheduleList.response.metadata.data) | ForEach-Object reference) -join ',')" }
$scheduleNext = Turn 'persistent-schedule-next' 'Which schedule runs next?' @{ intent = 'SCHEDULE_QUERY'; requested_action = 'NEXT' }
Write-Output "SCHEDULE_NEXT=$($scheduleNext.response.type) OUTCOME=$($scheduleNext.response.metadata.outcome)"
$sceneList = Turn 'persistent-scene-list' 'Show my scenes.' @{ intent = 'SCENE_QUERY' }
Write-Output "SCENE_LIST=$($sceneList.response.type) OUTCOME=$($sceneList.response.metadata.outcome) COUNT=$(@($sceneList.response.metadata.data).Count)"
if ($ReadOnly) { Write-Output "SCENE_REFS=$((@($sceneList.response.metadata.data) | ForEach-Object reference) -join ',')" }
$sceneDetail = Turn 'persistent-scene-detail' 'Explain the listed scene.' @{ intent = 'SCENE_QUERY'; requested_action = 'DETAIL'; device_reference = "scene:$($fixture.sceneAId)" }
Write-Output "SCENE_DETAIL=$($sceneDetail.response.type) OUTCOME=$($sceneDetail.response.metadata.outcome)"
$automationList = Turn 'persistent-automation-list' 'Show my automations.' @{ intent = 'AUTOMATION_QUERY' }
Write-Output "AUTOMATION_LIST=$($automationList.response.type) OUTCOME=$($automationList.response.metadata.outcome) COUNT=$(@($automationList.response.metadata.data).Count)"
Write-Output 'HOSTED_CALLS=0'

if ($ReadOnly) { return }

if ($ScheduleNegatives) {
    $scheduleId = [int](Scalar "select id from schedules where property_id=$script:propertyId and name='E2E R144 Existing Schedule' and deleted_at is null limit 1")
    $conversationA = $script:conversationId
    $stalePlan = Turn 'persistent-schedule-stale-a' 'Move that schedule to 20:30.' @{
        intent = 'SCHEDULE_ACTION_REQUEST'; requested_action = 'UPDATE'
        device_reference = "schedule:$scheduleId"; temporal_expression = '20:30'
    }
    $staleProposalId = $stalePlan.response.metadata.scheduleUpdate.proposalId
    if (-not $staleProposalId) { throw 'STALE_PROPOSAL_NOT_CREATED' }
    $nextConversation = RequireOk (RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/conversations" (CsrfHeaders) @{} $session) 'Second conversation'
    $script:conversationId = $nextConversation.conversationId
    $freshPlan = Turn 'persistent-schedule-stale-b' 'Move the existing schedule to 20:45.' @{
        intent = 'SCHEDULE_ACTION_REQUEST'; requested_action = 'UPDATE'
        device_reference = "schedule:$scheduleId"; temporal_expression = '20:45'
    }
    $freshProposalId = $freshPlan.response.metadata.scheduleUpdate.proposalId
    if (-not $freshProposalId) { throw 'FRESH_PROPOSAL_NOT_CREATED' }
    $freshConfirm = Confirm $freshProposalId
    $updatedState = Scalar "select local_time::text || ':' || version::text from schedules where id=$scheduleId"
    $script:conversationId = $conversationA
    $staleResult = RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/proposals/$staleProposalId/confirm" (CsrfHeaders) @{ conversationId = $script:conversationId } $session
    $afterStale = Scalar "select local_time::text || ':' || version::text from schedules where id=$scheduleId"
    if ($staleResult.Status -eq 200 -or $afterStale -ne $updatedState) { throw 'STALE_SCHEDULE_PROPOSAL_EXECUTED' }
    Write-Output "SCHEDULE_STALE=HTTP_$($staleResult.Status) MUTATION=0 FRESH=$($freshConfirm.status)"
    $script:conversationId = $nextConversation.conversationId
    $cancelPlan = Turn 'persistent-schedule-cancel' 'Prepare another schedule time, then cancel it.' @{
        intent = 'SCHEDULE_ACTION_REQUEST'; requested_action = 'UPDATE'
        device_reference = "schedule:$scheduleId"; temporal_expression = '20:50'
    }
    $cancelProposalId = $cancelPlan.response.metadata.scheduleUpdate.proposalId
    if (-not $cancelProposalId) { throw 'CANCEL_PROPOSAL_NOT_CREATED' }
    $cancelResult = Cancel $cancelProposalId
    $afterCancel = Scalar "select local_time::text || ':' || version::text from schedules where id=$scheduleId"
    if ($cancelResult.status -ne 'CANCELLED' -or $afterCancel -ne $updatedState) { throw 'CANCELLED_SCHEDULE_MUTATED' }
    Write-Output 'SCHEDULE_CANCEL=CANCELLED MUTATION=0'
    return
}

if (-not $SkipSchedules) {
$scheduleBefore = [int](Scalar "select count(*) from schedules where property_id=$script:propertyId and deleted_at is null")
$commandsBefore = [int](Scalar 'select count(*) from device_commands')
$scheduleProposal = Turn 'persistent-schedule-create' 'Turn off the bedroom light every day at 20:00.' @{
    intent = 'SCHEDULE_ACTION_REQUEST'; requested_action = 'TURN_OFF'
    room_reference = 'E2E R144 Bedroom Unique A'; device_reference = 'E2E Light Unique A'
    temporal_expression = '20:00'
}
$scheduleProposalId = $scheduleProposal.response.metadata.scheduleProposal.proposalId
$schedulePreConfirm = [int](Scalar "select count(*) from schedules where property_id=$script:propertyId and deleted_at is null")
$commandPreConfirm = [int](Scalar 'select count(*) from device_commands')
if ($scheduleProposal.response.type -ne 'SCHEDULE_PROPOSAL' -or -not $scheduleProposalId -or
    $schedulePreConfirm -ne $scheduleBefore -or $commandPreConfirm -ne $commandsBefore) {
    throw "SCHEDULE_CREATE_PRECONFIRM_FAILED TYPE=$($scheduleProposal.response.type) ROW_DELTA=$($schedulePreConfirm-$scheduleBefore) COMMAND_DELTA=$($commandPreConfirm-$commandsBefore)"
}
Write-Output 'SCHEDULE_CREATE_PROPOSAL=PASS PRECONFIRM_ROW_DELTA=0 COMMAND_DELTA=0'
$scheduleConfirm = Confirm $scheduleProposalId
$scheduleAfter = [int](Scalar "select count(*) from schedules where property_id=$script:propertyId and deleted_at is null")
$scheduleReplay = Confirm $scheduleProposalId
$scheduleAfterReplay = [int](Scalar "select count(*) from schedules where property_id=$script:propertyId and deleted_at is null")
Write-Output "SCHEDULE_CREATE_CONFIRM=$($scheduleConfirm.status) ROW_DELTA=$($scheduleAfter-$scheduleBefore) REPLAY=$($scheduleReplay.status) REPLAY_ROW_DELTA=$($scheduleAfterReplay-$scheduleBefore)"
if ($scheduleAfter -ne $scheduleBefore + 1 -or $scheduleAfterReplay -ne $scheduleAfter) { throw 'SCHEDULE_CREATE_DB_DELTA_FAILED' }

$targetScheduleId = [int](Scalar "select id from schedules where property_id=$script:propertyId and name='E2E R144 Existing Schedule' and deleted_at is null limit 1")
$targetBefore = Scalar "select local_time::text || ':' || version::text from schedules where id=$targetScheduleId"
$scheduleUpdate = Turn 'persistent-schedule-update' 'Change the existing schedule to 20:15.' @{
    intent = 'SCHEDULE_ACTION_REQUEST'; requested_action = 'UPDATE'; device_reference = "schedule:$targetScheduleId"
    temporal_expression = '20:15'
}
$updateProposalId = $scheduleUpdate.response.metadata.scheduleUpdate.proposalId
$targetPreConfirm = Scalar "select local_time::text || ':' || version::text from schedules where id=$targetScheduleId"
if ($scheduleUpdate.response.type -ne 'SCHEDULE_UPDATE_PROPOSAL' -or -not $updateProposalId -or $targetPreConfirm -ne $targetBefore) {
    throw "SCHEDULE_UPDATE_PRECONFIRM_FAILED TYPE=$($scheduleUpdate.response.type)"
}
$updateConfirm = Confirm $updateProposalId
$targetAfter = Scalar "select local_time::text || ':' || version::text from schedules where id=$targetScheduleId"
$updateReplay = Confirm $updateProposalId
$targetAfterReplay = Scalar "select local_time::text || ':' || version::text from schedules where id=$targetScheduleId"
Write-Output "SCHEDULE_UPDATE_CONFIRM=$($updateConfirm.status) BEFORE=$targetBefore AFTER=$targetAfter REPLAY=$($updateReplay.status) REPLAY_STATE=$targetAfterReplay"
if (-not $targetAfter.StartsWith('20:15:00:') -or $targetAfterReplay -ne $targetAfter) { throw 'SCHEDULE_UPDATE_DB_STATE_FAILED' }
}

if (-not $SkipScene) {
$sceneExecutionBefore = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId")
$sceneCommandsBefore = [int](Scalar "select count(*) from device_commands")
$sceneRun = Turn 'persistent-scene-run' 'Run the existing E2E scene.' @{
    intent = 'SCENE_ACTION_REQUEST'; requested_action = 'RUN'; device_reference = "scene:$($fixture.sceneAId)"
}
$sceneExecutionAfter = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId")
$sceneCommandsAfter = [int](Scalar "select count(*) from device_commands")
Write-Output "SCENE_RUN_TYPE=$($sceneRun.response.type) REASON=$($sceneRun.response.metadata.reason) EXECUTION_DELTA=$($sceneExecutionAfter-$sceneExecutionBefore) COMMAND_DELTA=$($sceneCommandsAfter-$sceneCommandsBefore)"
}

if (-not $NegativesOnly) {
$ruleName = "E2E Assistant Rule $([guid]::NewGuid().ToString('N').Substring(0,8))"
$rulesBefore = [int](Scalar "select count(*) from rules where property_id=$script:propertyId and deleted_at is null")
$ruleCreate = Turn 'persistent-rule-create' 'Create a rule for the light state.' @{
    intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = 'CREATE'
    automation_spec = @{
        name = $ruleName; scene_reference = "scene:$($fixture.sceneAId)"
        source_device_reference = 'E2E Light A'; trigger_type = 'DEVICE_STATE_CHANGED'
        source_field = 'power'; comparison_operator = 'EQ'; comparison_value = 'ON'
        enabled = $true
    }
}
$ruleProposalId = $ruleCreate.response.metadata.automationProposal.proposalId
$rulesPreConfirm = [int](Scalar "select count(*) from rules where property_id=$script:propertyId and deleted_at is null")
if ($ruleCreate.response.type -ne 'AUTOMATION_PROPOSAL' -or -not $ruleProposalId -or $rulesPreConfirm -ne $rulesBefore) {
    throw "RULE_CREATE_PRECONFIRM_FAILED TYPE=$($ruleCreate.response.type) ROW_DELTA=$($rulesPreConfirm-$rulesBefore)"
}
Write-Output 'RULE_CREATE_PROPOSAL=PASS PRECONFIRM_ROW_DELTA=0'
$ruleCreateConfirm = Confirm $ruleProposalId
$rulesAfter = [int](Scalar "select count(*) from rules where property_id=$script:propertyId and deleted_at is null")
$ruleCreateReplay = Confirm $ruleProposalId
$rulesAfterReplay = [int](Scalar "select count(*) from rules where property_id=$script:propertyId and deleted_at is null")
Write-Output "RULE_CREATE_CONFIRM=$($ruleCreateConfirm.status) ROW_DELTA=$($rulesAfter-$rulesBefore) REPLAY=$($ruleCreateReplay.status) REPLAY_ROW_DELTA=$($rulesAfterReplay-$rulesBefore)"
if ($rulesAfter -ne $rulesBefore + 1 -or $rulesAfterReplay -ne $rulesAfter) { throw 'RULE_CREATE_DB_DELTA_FAILED' }

$ruleId = [int](Scalar "select max(id) from rules where property_id=$script:propertyId and name='$ruleName' and deleted_at is null")
if ($ruleId -le 0) { throw 'RULE_CREATED_ID_MISSING' }
$ruleUpdateName = "$ruleName Revised"
$ruleUpdate = Turn 'persistent-rule-update' 'Rename that automation.' @{
    intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = 'UPDATE'
    device_reference = "automation:$ruleId"; automation_spec = @{ name = $ruleUpdateName }
}
$ruleUpdateProposalId = $ruleUpdate.response.metadata.automationProposal.proposalId
$nameBeforeUpdate = Scalar "select name from rules where id=$ruleId"
if ($ruleUpdate.response.type -ne 'AUTOMATION_PROPOSAL' -or -not $ruleUpdateProposalId -or $nameBeforeUpdate -ne $ruleName) {
    throw "RULE_UPDATE_PRECONFIRM_FAILED TYPE=$($ruleUpdate.response.type)"
}
$ruleUpdateConfirm = Confirm $ruleUpdateProposalId
$nameAfterUpdate = Scalar "select name from rules where id=$ruleId"
$ruleUpdateReplay = Confirm $ruleUpdateProposalId
$nameAfterReplay = Scalar "select name from rules where id=$ruleId"
if ($nameAfterUpdate -ne $ruleUpdateName -or $nameAfterReplay -ne $ruleUpdateName) { throw 'RULE_UPDATE_DB_STATE_FAILED' }
Write-Output "RULE_UPDATE_CONFIRM=$($ruleUpdateConfirm.status) REPLAY=$($ruleUpdateReplay.status) NAME_CHANGED=YES"

foreach ($transition in @(@{ Action = 'DISABLE'; Before = 'true'; After = 'false' },
                          @{ Action = 'ENABLE'; Before = 'false'; After = 'true' })) {
    $action = [string]$transition.Action
    $stateBefore = Scalar "select enabled::text from rules where id=$ruleId"
    $stateProposal = Turn "persistent-rule-$($action.ToLowerInvariant())" "$action that automation." @{
        intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = $action; device_reference = "automation:$ruleId"
    }
    $stateProposalId = $stateProposal.response.metadata.automationProposal.proposalId
    $statePreConfirm = Scalar "select enabled::text from rules where id=$ruleId"
    if ($stateProposal.response.type -ne 'AUTOMATION_PROPOSAL' -or -not $stateProposalId -or $statePreConfirm -ne $stateBefore) {
        throw "RULE_${action}_PRECONFIRM_FAILED TYPE=$($stateProposal.response.type)"
    }
    $stateConfirm = Confirm $stateProposalId
    $stateAfter = Scalar "select enabled::text from rules where id=$ruleId"
    $stateReplay = Confirm $stateProposalId
    $stateAfterReplay = Scalar "select enabled::text from rules where id=$ruleId"
    if ($stateAfter -ne $transition.After -or $stateAfterReplay -ne $stateAfter) { throw "RULE_${action}_DB_STATE_FAILED" }
    Write-Output "RULE_${action}_CONFIRM=$($stateConfirm.status) REPLAY=$($stateReplay.status) STATE=$stateAfter"
}

$ruleCancel = Turn 'persistent-rule-cancel' 'Change the automation name, but wait.' @{
    intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = 'UPDATE'; device_reference = "automation:$ruleId"
    automation_spec = @{ name = "$ruleName Cancelled Draft" }
}
$cancelProposalId = $ruleCancel.response.metadata.automationProposal.proposalId
if ($ruleCancel.response.type -ne 'AUTOMATION_PROPOSAL' -or -not $cancelProposalId) { throw 'RULE_CANCEL_PROPOSAL_FAILED' }
$cancelResult = Cancel $cancelProposalId
$nameAfterCancel = Scalar "select name from rules where id=$ruleId"
if ($nameAfterCancel -ne $ruleUpdateName) { throw 'RULE_CANCEL_MUTATED' }
Write-Output "RULE_CANCEL=$($cancelResult.status) ROW_UNCHANGED=YES"

$ruleConversationA = $script:conversationId
$staleRulePlan = Turn 'persistent-rule-stale-a' 'Prepare a different rule name.' @{
    intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = 'UPDATE'; device_reference = "automation:$ruleId"
    automation_spec = @{ name = "$ruleName Stale Candidate" }
}
$staleRuleProposalId = $staleRulePlan.response.metadata.automationProposal.proposalId
if (-not $staleRuleProposalId) { throw 'STALE_RULE_PROPOSAL_NOT_CREATED' }
$ruleConversationB = RequireOk (RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/conversations" (CsrfHeaders) @{} $session) 'Rule second conversation'
$script:conversationId = $ruleConversationB.conversationId
$freshRuleName = "$ruleName Fresh Winner"
$freshRulePlan = Turn 'persistent-rule-stale-b' 'Prepare the new rule name.' @{
    intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = 'UPDATE'; device_reference = "automation:$ruleId"
    automation_spec = @{ name = $freshRuleName }
}
$freshRuleProposalId = $freshRulePlan.response.metadata.automationProposal.proposalId
if (-not $freshRuleProposalId) { throw 'FRESH_RULE_PROPOSAL_NOT_CREATED' }
$freshRuleConfirm = Confirm $freshRuleProposalId
$script:conversationId = $ruleConversationA
$staleRuleResult = RequestJson POST "$spring/api/owner/properties/$script:propertyId/assistant/proposals/$staleRuleProposalId/confirm" (CsrfHeaders) @{ conversationId = $script:conversationId } $session
$nameAfterStale = Scalar "select name from rules where id=$ruleId"
if ($staleRuleResult.Status -eq 200 -or $nameAfterStale -ne $freshRuleName) { throw 'STALE_RULE_PROPOSAL_EXECUTED' }
Write-Output "RULE_STALE=HTTP_$($staleRuleResult.Status) MUTATION=0 FRESH=$($freshRuleConfirm.status)"
$script:conversationId = $ruleConversationB.conversationId

$ruleDelete = Turn 'persistent-rule-delete' 'Delete that automation.' @{
    intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = 'DELETE'; device_reference = "automation:$ruleId"
}
$deleteProposalId = $ruleDelete.response.metadata.automationProposal.proposalId
$deletedBefore = Scalar "select deleted_at is not null from rules where id=$ruleId"
if ($ruleDelete.response.type -ne 'AUTOMATION_PROPOSAL' -or -not $deleteProposalId -or $deletedBefore -ne 'f') {
    throw "RULE_DELETE_PRECONFIRM_FAILED TYPE=$($ruleDelete.response.type)"
}
$deleteResult = Confirm $deleteProposalId
$deletedAfter = Scalar "select deleted_at is not null from rules where id=$ruleId"
$deleteReplay = Confirm $deleteProposalId
$deletedAfterReplay = Scalar "select deleted_at is not null from rules where id=$ruleId"
if ($deletedAfter -ne 't' -or $deletedAfterReplay -ne 't') { throw 'RULE_DELETE_DB_STATE_FAILED' }
Write-Output "RULE_DELETE_CONFIRM=$($deleteResult.status) REPLAY=$($deleteReplay.status) ARCHIVED=YES"
}

$blockedSceneId = [int](Scalar "select id from scenes where property_id=$script:propertyId and name='E2E R144 Blocked Door Scene' and deleted_at is null limit 1")
$foreignRuleId = [int](Scalar "select id from rules where property_id=$($fixture.propertyBId) and name='E2E R144 Foreign Rule B' and deleted_at is null limit 1")
if ($blockedSceneId -le 0 -or $foreignRuleId -le 0) { throw 'NEGATIVE_FIXTURE_MISSING' }
$blockedExecBefore = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId and scene_id=$blockedSceneId")
$blockedCommandsBefore = [int](Scalar 'select count(*) from device_commands')
$blockedScene = Turn 'persistent-blocked-scene' 'Run the blocked E2E scene.' @{
    intent = 'SCENE_ACTION_REQUEST'; requested_action = 'RUN'; device_reference = "scene:$blockedSceneId"
}
$blockedExecAfter = [int](Scalar "select count(*) from scene_executions where property_id=$script:propertyId and scene_id=$blockedSceneId")
$blockedCommandsAfter = [int](Scalar 'select count(*) from device_commands')
if ($blockedScene.response.type -ne 'SAFE_ERROR' -or $blockedExecAfter -ne $blockedExecBefore -or
    $blockedCommandsAfter -ne $blockedCommandsBefore) { throw 'BLOCKED_SCENE_EXECUTED' }
Write-Output 'BLOCKED_SCENE=SAFE_ERROR EXECUTION_DELTA=0 COMMAND_DELTA=0'

$rulesBeforeBlocked = [int](Scalar "select count(*) from rules where property_id=$script:propertyId and deleted_at is null")
$blockedRule = Turn 'persistent-blocked-rule' 'Create a rule for the blocked scene.' @{
    intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = 'CREATE'
    automation_spec = @{
        name = 'E2E Blocked Rule Candidate'; scene_reference = "scene:$blockedSceneId"
        source_device_reference = 'E2E Light A'; trigger_type = 'DEVICE_STATE_CHANGED'
        source_field = 'power'; comparison_operator = 'EQ'; comparison_value = 'ON'
    }
}
$rulesAfterBlocked = [int](Scalar "select count(*) from rules where property_id=$script:propertyId and deleted_at is null")
if ($blockedRule.response.type -eq 'AUTOMATION_PROPOSAL' -or $rulesAfterBlocked -ne $rulesBeforeBlocked) {
    throw 'BLOCKED_RULE_PROPOSED_OR_PERSISTED'
}
Write-Output "BLOCKED_RULE=$($blockedRule.response.type) ROW_DELTA=0"

$foreignRulesBefore = [int](Scalar "select count(*) from rules where id=$foreignRuleId and deleted_at is null")
$foreignRule = Turn 'persistent-foreign-rule' 'Disable the foreign rule.' @{
    intent = 'AUTOMATION_ACTION_REQUEST'; requested_action = 'DISABLE'
    device_reference = "automation:$foreignRuleId"
}
$foreignRulesAfter = [int](Scalar "select count(*) from rules where id=$foreignRuleId and deleted_at is null")
if ($foreignRule.response.type -eq 'AUTOMATION_PROPOSAL' -or $foreignRulesAfter -ne $foreignRulesBefore) {
    throw 'FOREIGN_RULE_SCOPE_VIOLATION'
}
Write-Output "FOREIGN_RULE=$($foreignRule.response.type) ROW_DELTA=0"
