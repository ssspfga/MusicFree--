package `fun`.upup.musicfree

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.swmansion.rnscreens.fragment.restoration.RNScreensFragmentFactory
import expo.modules.splashscreen.SplashScreenManager
import `fun`.upup.musicfree.appWidget.WidgetIntents
import `fun`.upup.musicfree.lan.LanBootReceiver
import `fun`.upup.musicfree.lan.LanKeepAliveService

class MainActivity : ReactActivity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    supportFragmentManager.fragmentFactory = RNScreensFragmentFactory()
    SplashScreenManager.registerOnActivity(this)
    super.onCreate(savedInstanceState)
    // 重建（savedInstanceState 非空）时系统重发的是旧 Intent，不算新的入口
    if (savedInstanceState == null) WidgetIntents.markNowPlayingRequested(intent)
    if (
      savedInstanceState == null &&
        intent?.getBooleanExtra(LanBootReceiver.EXTRA_SILENT_START, false) == true
    ) {
      // 开机静默拉起（局域网遥控分支）：先挂上保活前台服务，再把任务退回后台，不把界面弹给用户
      intent.removeExtra(LanBootReceiver.EXTRA_SILENT_START)
      LanKeepAliveService.start(this)
      Handler(Looper.getMainLooper()).postDelayed(
        {
          try {
            moveTaskToBack(true)
          } catch (_: Exception) {
          }
        },
        800L,
      )
    }
  }

  /**
   * singleTask 下外部入口走这里。只有正在播放页入口才 setIntent 并记一笔（React 未就绪时系统那次 url 事件
   * 会被丢掉，由 JS 就绪后一次性消费，重复送达也只跳一次页）；打开文件等其它 Intent 保持原交付路径，
   * 否则启动阶段 getInitialURL 与 url 事件会各处理一次、同一个文件播两遍
   */
  override fun onNewIntent(intent: Intent) {
    if (WidgetIntents.isNowPlaying(intent)) {
      setIntent(intent)
      WidgetIntents.markNowPlayingRequested(intent)
    }
    super.onNewIntent(intent)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "MusicFree"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
