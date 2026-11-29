import type { OwnerPolicyRule, PermissionScope } from '../../types/domain';
import { createMockOwnerDeviceAccessStore } from './mock-owner-device-access-fixture';

const scope = (value: Record<string, unknown>) => value as PermissionScope;

describe('owner device access repository', () => {
  it('deep clones truthful installed-device and membership snapshots', async () => {
    const repository=createMockOwnerDeviceAccessStore(); const first=await repository.getWorkspace('user-youssef-benkirane','house-villa-oceanic');
    expect(first.memberships.map((item)=>item.houseId)).toEqual(['house-villa-oceanic','house-villa-noor']);
    expect(first.devices.some((item)=>item.modelName==='Smart Door Lock')).toBe(true); expect(first.devices.find((item)=>item.modelName==='Presence Sensor')?.commands.map((item)=>item.code)).toEqual(['READ_STATE','READ_EVENTS']);
    (first.rules[0] as unknown as {decision:string}).decision='DENY'; const clean=await repository.getWorkspace('user-youssef-benkirane','house-villa-oceanic'); expect(clean.rules[0]?.decision).toBe('INHERIT');
  });

  it('persists and reloads Oceanic and Noor policies with isolated rules, revisions and audits', async () => {
    const repository=createMockOwnerDeviceAccessStore();
    const oceanicBefore=await repository.getWorkspace('user-youssef-benkirane','house-villa-oceanic'); const noorBefore=await repository.getWorkspace('user-youssef-benkirane','house-villa-noor');
    expect(noorBefore.devices.map((item)=>item.instanceId)).toEqual(['device-light-noor-suite-001']);
    const noorRules=noorBefore.rules.map((rule)=>({...rule,decision:'ALLOW' as const}));
    const noorSaved=await repository.savePolicy(noorBefore.user.id,noorBefore.property.houseId,{expectedRevision:noorBefore.revision,rules:noorRules,actorName:'Noor Admin',reason:'Noor owner request'});
    const noorReloaded=await repository.getWorkspace(noorBefore.user.id,noorBefore.property.houseId); const oceanicAfterNoor=await repository.getWorkspace(oceanicBefore.user.id,oceanicBefore.property.houseId);
    expect(noorSaved.revision).toBe(noorBefore.revision+1); expect(noorReloaded.rules[0]?.decision).toBe('ALLOW'); expect(noorReloaded.revision).toBe(noorSaved.revision);
    expect(noorReloaded.audits[0]).toMatchObject({actorName:'Noor Admin',targetUserName:'Youssef Benkirane',houseName:'Villa Noor',oldDecision:'INHERIT',newDecision:'ALLOW',reason:'Noor owner request'});
    expect(oceanicAfterNoor).toMatchObject({revision:oceanicBefore.revision,rules:oceanicBefore.rules,audits:oceanicBefore.audits});
    const oceanicRules=oceanicBefore.rules.map((rule,index)=>index===0?{...rule,decision:'ALLOW' as const}:rule); await repository.savePolicy(oceanicBefore.user.id,oceanicBefore.property.houseId,{expectedRevision:oceanicBefore.revision,rules:oceanicRules,actorName:'Oceanic Admin'});
    const noorAfterOceanic=await repository.getWorkspace(noorBefore.user.id,noorBefore.property.houseId); expect(noorAfterOceanic).toMatchObject({revision:noorReloaded.revision,rules:noorReloaded.rules,audits:noorReloaded.audits});
    await expect(repository.savePolicy(noorBefore.user.id,noorBefore.property.houseId,{expectedRevision:noorBefore.revision,rules:noorRules,actorName:'Stale Admin'})).rejects.toThrow(/stale/);
  });

  it('provides an exact, isolated Villa Azure owner, room and installed-device workspace', async () => {
    const repository=createMockOwnerDeviceAccessStore(); const azure=await repository.getWorkspace('user-karim-bennani','azure');
    expect(azure.user).toMatchObject({id:'user-karim-bennani',name:'Karim Bennani',avatarAssetId:'avatar.owner.karim'}); expect(azure.property).toMatchObject({houseId:'azure',houseName:'Villa Azure'});
    expect(azure.rooms.map((room)=>room.id)).toContain('room-master-suite'); expect(azure.devices.map((device)=>device.instanceId)).toContain('instance-room-master-suite-2');
    const changed=azure.rules.map((rule)=>({...rule,decision:'ALLOW' as const})); await repository.savePolicy(azure.user.id,azure.property.houseId,{expectedRevision:azure.revision,rules:changed,actorName:'Azure Admin',reason:'Azure owner request'});
    const reload=await repository.getWorkspace(azure.user.id,azure.property.houseId); expect(reload.rules[0]?.decision).toBe('ALLOW'); expect(reload.audits[0]).toMatchObject({targetUserName:'Karim Bennani',houseName:'Villa Azure'});
    await expect(repository.getWorkspace('user-youssef-benkirane','azure')).rejects.toThrow(/membership/);
  });

  it('rejects cross-property, foreign-room, foreign-device, unsupported-command and safety scopes', async () => {
    const repository=createMockOwnerDeviceAccessStore(); const noor=await repository.getWorkspace('user-youssef-benkirane','house-villa-noor');
    const save = (rule: OwnerPolicyRule) => repository.savePolicy(noor.user.id,noor.property.houseId,{expectedRevision:noor.revision,rules:[rule],actorName:'Security Admin'});
    await expect(save({id:'cross-property',scope:scope({kind:'PROPERTY',houseId:'house-villa-oceanic'}),decision:'ALLOW'})).rejects.toThrow(/another property/);
    await expect(save({id:'foreign-room',scope:scope({kind:'ROOM',houseId:'house-villa-noor',roomId:'room-oceanic-entrance'}),decision:'ALLOW'})).rejects.toThrow(/room does not belong/);
    await expect(save({id:'foreign-device',scope:scope({kind:'DEVICE',houseId:'house-villa-noor',deviceInstanceId:'device-lock-entrance-001'}),decision:'ALLOW'})).rejects.toThrow(/device does not belong/);
    await expect(save({id:'unsupported-command',scope:scope({kind:'CAPABILITY',houseId:'house-villa-noor',deviceInstanceId:'device-light-noor-suite-001',capabilityId:'cap-lock',command:'UNLOCK'}),decision:'ALLOW'})).rejects.toThrow(/not supported/);
    const oceanic=await repository.getWorkspace('user-youssef-benkirane','house-villa-oceanic'); const locked={id:'safety',scope:scope({kind:'CAPABILITY',houseId:oceanic.property.houseId,deviceInstanceId:'device-gateway-oceanic-001',capabilityId:'cap-gateway-admin',command:'RESTART_GATEWAY'}),decision:'ALLOW' as const};
    await expect(repository.savePolicy(oceanic.user.id,oceanic.property.houseId,{expectedRevision:oceanic.revision,rules:[locked],actorName:'Security Admin'})).rejects.toThrow(/cannot be overridden/);
    expect((await repository.getWorkspace(noor.user.id,noor.property.houseId)).revision).toBe(noor.revision);
  });

  it('audits every removed override as an explicit old decision to INHERIT transition', async () => {
    const repository=createMockOwnerDeviceAccessStore(); const current=await repository.getWorkspace('user-youssef-benkirane','house-villa-oceanic'); const removed=current.rules.find((rule)=>rule.decision==='DENY'); expect(removed).toBeDefined();
    const saved=await repository.savePolicy(current.user.id,current.property.houseId,{expectedRevision:current.revision,rules:current.rules.filter((rule)=>rule.id!==removed?.id),actorName:'Security Admin',reason:'Return room to inheritance'});
    expect(saved.audits[0]).toMatchObject({actorName:'Security Admin',targetUserName:'Youssef Benkirane',houseName:'Villa Oceanic',oldDecision:'DENY',newDecision:'INHERIT',reason:'Return room to inheritance'}); expect(saved.audits[0]?.target).toContain('room');
  });
});
