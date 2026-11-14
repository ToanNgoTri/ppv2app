package com.ppapp.face

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import java.io.InputStream

/** Đọc ảnh cho nhận diện khuôn mặt: thu nhỏ vừa đủ và xoay đúng chiều theo EXIF. */
object FaceImageLoader {
  private const val MAX_SIDE = 1600

  private fun open(context: Context, uri: String): InputStream {
    val u = Uri.parse(uri)
    return if (u.scheme == null || u.scheme == "file") {
      java.io.FileInputStream(u.path ?: uri)
    } else {
      context.contentResolver.openInputStream(u)
        ?: throw IllegalArgumentException("Không mở được ảnh: $uri")
    }
  }

  /**
   * Đọc ảnh, thu nhỏ để cạnh dài <= MAX_SIDE (đủ nét để căn mặt, đỡ tốn RAM),
   * rồi xoay theo EXIF — ảnh chụp dọc thường được lưu ngang kèm cờ xoay.
   */
  fun load(context: Context, uri: String): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(context, uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0) throw IllegalArgumentException("Tệp không phải ảnh")

    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_SIDE) sample *= 2
    val opts = BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    var bmp = open(context, uri).use { BitmapFactory.decodeStream(it, null, opts) }
      ?: throw IllegalArgumentException("Không giải mã được ảnh")

    val longSide = maxOf(bmp.width, bmp.height)
    if (longSide > MAX_SIDE) {
      val s = MAX_SIDE.toFloat() / longSide
      val scaled = Bitmap.createScaledBitmap(bmp, (bmp.width * s).toInt(), (bmp.height * s).toInt(), true)
      if (scaled !== bmp) bmp.recycle()
      bmp = scaled
    }

    val orientation = try {
      open(context, uri).use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
    } catch (_: Exception) {
      ExifInterface.ORIENTATION_NORMAL
    }
    val m = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.postScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.postScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { m.postRotate(90f); m.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_TRANSVERSE -> { m.postRotate(270f); m.postScale(-1f, 1f) }
      else -> return bmp
    }
    val rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
    if (rotated !== bmp) bmp.recycle()
    return rotated
  }
}
