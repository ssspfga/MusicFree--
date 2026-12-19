/**
 * 分支版升级交互流程（设置页手动检查 / 启动自动检查共用）：
 * 复用官方升级弹窗（版本 / 更新说明 / 跳过此版本），用户点「下载」→ 原生下载 APK → 调起系统安装器覆盖安装
 */
import { showToast } from '@/components/overlay';
import { lanUpdate } from '@/core/lanUpdate';
import { t } from '@/i18n';
import { showAppUpdateDialog } from '@/widgets/overlays/AppUpdateDialog';

import type { LanUpdateRelease } from '@/core/lanUpdate';

/** 弹出升级弹窗并处理下载安装；返回是否成功调起安装 */
export async function promptLanUpdate(release: LanUpdateRelease): Promise<boolean> {
    const action = await showAppUpdateDialog({
        release: {
            version: release.version,
            changeLog: release.notes,
            changeLogEn: release.notes,
            downloadUrls: [release.apkUrl],
        },
        initialSkipVersion: lanUpdate.isVersionSkipped(release.version),
        onSkipVersionChange: skipped =>
            lanUpdate.setVersionSkipped(release.version, skipped),
    });
    if (action !== 'download') {
        return false;
    }
    showToast(t('settings.lan.downloading', { version: release.version }));
    const result = await lanUpdate.downloadAndInstall(release);
    if (result.ok) {
        showToast(t('settings.lan.installStarted'));
        return true;
    }
    if (result.code === 'E_NEED_PERMISSION') {
        // 原生已打开「安装未知应用」授权页
        showToast(t('settings.lan.needPermission'), { type: 'error' });
    } else {
        showToast(t('settings.lan.updateFailed', { error: result.message }), {
            type: 'error',
        });
    }
    return false;
}

/** 设置页「检查升级」：立即检查并给出明确反馈 */
export async function checkLanUpdateManually(): Promise<void> {
    showToast(t('settings.lan.checking'));
    const result = await lanUpdate.check();
    if (result.kind === 'upToDate') {
        showToast(t('settings.lan.upToDate', { version: result.version }));
        return;
    }
    if (result.kind === 'failed') {
        showToast(t('settings.lan.checkFailed', { error: result.error }), {
            type: 'error',
        });
        return;
    }
    await promptLanUpdate(result.release);
}
