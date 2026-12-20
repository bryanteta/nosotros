package expo.modules.nosotrosalarm

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Puente JS → servicio que suena como despertador (ver AlarmService). */
class NosotrosAlarmModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("NosotrosAlarm")

    Function("start") { title: String, body: String ->
      AlarmService.start(context, title, body)
    }

    Function("stop") {
      AlarmService.stop(context)
    }

    Function("isRinging") {
      AlarmService.ringing
    }
  }
}
