package com.ppapp.face

import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import com.facebook.fbreact.specs.NativeFaceRecognizerSpec
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import java.util.concurrent.Executors

/**
 * Nhận diện khuôn mặt chạy hoàn toàn trên điện thoại (onnxruntime-android).
 * Model ở assets/face/ (gói buffalo_s của InsightFace) — PHẢI trùng model
 * ppv2/face-server dùng để quét kho ảnh, nếu không vector sẽ không so được.
 *
 * Thuật toán nằm ở FacePipeline.java (Java thuần, đã đối chiếu với InsightFace
 * Python); lớp này chỉ lo đọc ảnh, xoay theo EXIF và chuyển kết quả sang JS.
 */
@ReactModule(name = FaceRecognizerModule.NAME)
class FaceRecognizerModule(reactContext: ReactApplicationContext) :
  NativeFaceRecognizerSpec(reactContext) {

  /** Một luồng: model không cần chạy song song, và tránh nạp model hai lần. */
  private val worker = Executors.newSingleThreadExecutor()
  private var pipeline: FacePipeline? = null

  override fun getName(): String = NAME

  override fun invalidate() {
    worker.shutdown()
    super.invalidate()
  }

  override fun detect(uri: String, maxFaces: Double, promise: Promise) {
    worker.execute {
      try {
        val bmp = FaceImageLoader.load(reactApplicationContext, uri)
        val w = bmp.width
        val h = bmp.height
        val px = IntArray(w * h)
        bmp.getPixels(px, 0, w, 0, 0, w, h)
        bmp.recycle()

        val faces = pipeline().run(px, w, h, maxFaces.toInt().coerceIn(1, 10))

        val list = Arguments.createArray()
        for (f in faces) {
          val m = Arguments.createMap()
          m.putArray("box", Arguments.createArray().apply { f.box.forEach { pushDouble(it.toDouble()) } })
          m.putDouble("score", f.score.toDouble())
          m.putArray(
            "embedding",
            Arguments.createArray().apply { f.embedding.forEach { pushDouble(it.toDouble()) } },
          )
          list.pushMap(m)
        }
        val res = Arguments.createMap()
        res.putInt("width", w)
        res.putInt("height", h)
        res.putArray("faces", list)
        promise.resolve(res)
      } catch (e: Throwable) {
        promise.reject("E_FACE", e.message ?: e.toString(), e)
      }
    }
  }

  private fun pipeline(): FacePipeline {
    pipeline?.let { return it }
    val env = OrtEnvironment.getEnvironment()
    fun session(name: String): OrtSession {
      val bytes = reactApplicationContext.assets.open("face/$name").use { it.readBytes() }
      return env.createSession(bytes, OrtSession.SessionOptions())
    }
    return FacePipeline(env, session("det_500m.onnx"), session("w600k_mbf.onnx")).also { pipeline = it }
  }

  companion object {
    const val NAME = "FaceRecognizer"
  }
}
