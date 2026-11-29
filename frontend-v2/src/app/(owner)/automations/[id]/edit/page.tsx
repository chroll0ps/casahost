'use client';
import { use } from 'react';
import { AutomationWizard } from '@/components/automations/AutomationWizard';
export default function EditAutomationPage({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <AutomationWizard ruleId={id} />; }
