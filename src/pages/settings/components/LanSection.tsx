import { useEffect, useState } from 'react';

import { showToast } from '@/components/overlay';
import { Section } from '@/components/ui/Section';
import { lan } from '@/core/lan';
import { appVersion } from '@/infra/device';
import { useT } from '@/i18n';
import { copyText } from '@/infra/clipboard';
import { checkLanUpdateManually } from '@/widgets/overlays/lanUpdateFlow';

import { ActionRow, SwitchRow } from './SettingRows';

import type { LanStatus } from '@/core/lan';
import type { ReactElement } from 'react';

/**
 * 局域网遥控分区（分支版新增）：开关 + 当前遥控台地址（点一下复制）
 * 原生只在 Android 有 NativeLanServer 模块，其它平台整块不渲染
 */
export function LanSection(): ReactElement | null {
    const t = useT();
    const [status, setStatus] = useState<LanStatus>(() => lan.getStatus());
    useEffect(() => {
        setStatus(lan.getStatus());
        return lan.subscribe(() => setStatus(lan.getStatus()));
    }, []);
    if (!status.supported) {
        return null;
    }
    return (
        <Section title={t('settings.lan.section')}>
            <SwitchRow
                configKey="lan.enabled"
                label={t('settings.lan.enable')}
                description={t('settings.lan.enableHint')}
            />
            <SwitchRow
                configKey="lan.autoStart"
                label={t('settings.lan.autoStart')}
                description={t('settings.lan.autoStartHint')}
            />
            <ActionRow
                label={t('settings.lan.checkUpdate')}
                description={t('settings.lan.checkUpdateHint')}
                value={t('settings.lan.currentVersion', { version: appVersion })}
                onPress={() => {
                    checkLanUpdateManually().catch(() => undefined);
                }}
            />
            {status.urls.map(url => (
                <ActionRow
                    key={url}
                    label={url}
                    description={t('settings.lan.copyHint')}
                    onPress={() => {
                        copyText(url)
                            .then(() => showToast(t('settings.lan.copied')))
                            .catch(() => undefined);
                    }}
                />
            ))}
            {status.running && status.urls.length === 0 ? (
                <ActionRow
                    label={t('settings.lan.noAddress')}
                    onPress={() => undefined}
                />
            ) : null}
            {status.lastError ? (
                <ActionRow
                    label={t('settings.lan.failed', { error: status.lastError })}
                    onPress={() => undefined}
                />
            ) : null}
        </Section>
    );
}
