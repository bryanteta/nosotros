package expo.modules.nosotrosprivacy

import android.os.Build
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Oculta el contenido de la app en la vista de aplicaciones recientes.
 *
 * - Android 13+: setRecentsScreenshotEnabled(false). El sistema no guarda la miniatura
 *   y las capturas siguen funcionando.
 * - Android 12 o anterior: no existe esa API, así que al salir (onPause) se pone
 *   FLAG_SECURE para que la miniatura salga en blanco y se quita al volver. Solo se
 *   quita si lo puso este módulo: si expo-screen-capture ya lo tenía puesto, no se toca.
 */
class NosotrosPrivacyModule : Module() {
  private var protectRecents = false
  private var addedSecureFlag = false

  private fun activity() = appContext.currentActivity

  private fun applyRecents() {
    val act = activity() ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      act.runOnUiThread { act.setRecentsScreenshotEnabled(!protectRecents) }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("NosotrosPrivacy")

    Function("setRecentsProtection") { enabled: Boolean ->
      protectRecents = enabled
      applyRecents()
    }

    Function("nativeRecentsApi") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
    }

    OnActivityEntersForeground {
      applyRecents()
      val act = activity() ?: return@OnActivityEntersForeground
      if (addedSecureFlag) {
        addedSecureFlag = false
        act.runOnUiThread { act.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
      }
    }

    OnActivityEntersBackground {
      if (!protectRecents || Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return@OnActivityEntersBackground
      val act = activity() ?: return@OnActivityEntersBackground
      val flags = act.window.attributes.flags
      if (flags and WindowManager.LayoutParams.FLAG_SECURE == 0) {
        addedSecureFlag = true
        act.runOnUiThread { act.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) }
      }
    }
  }
}
