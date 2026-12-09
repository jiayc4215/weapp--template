import { Buffer } from "node:buffer"

import { existsSync } from "node:fs"
import { consola } from "consola"
import { Jimp } from "jimp"
import jsQR from "jsqr"
import QRCode from "qrcode"

/**
 * 读取二维码图片中的文本内容。
 *
 * 传入本地路径时直接读取文件，传入网络地址时先下载再解析。
 *
 * @param {string} image 图片路径或网络地址
 * @returns {Promise<string>} 二维码中的文本内容
 */
export async function readQrcodeImageContent(image) {
  let input = image

  if (!existsSync(image)) {
    const response = await fetch(image)

    if (!response.ok) {
      throw new Error(`下载二维码图片失败：${response.status} ${response.statusText}`)
    }

    input = Buffer.from(await response.arrayBuffer())
  }

  const parsed = await Jimp.read(input)

  const scanData = jsQR(new Uint8ClampedArray(parsed.bitmap.data), parsed.bitmap.width, parsed.bitmap.height)

  if (!scanData) {
    throw new Error("扫描器 jsqr 未能识别出二维码内容")
  }

  return scanData.data
}

/**
 * 将文本内容转换成二维码输出在控制台上。
 *
 * @param {string} content 二维码内容
 * @returns {Promise<void>}
 */
export async function printQrcode2Terminal(content) {
  const terminal = await QRCode.toString(content, {
    type: "terminal",
    small: true
  })

  consola.log(terminal)
}

/**
 * 生成二维码图片到指定路径。
 *
 * @param {string} path 图片输出路径
 * @param {string} content 二维码内容
 * @returns {Promise<void>}
 */
export async function generateQrcodeImageFile(path, content) {
  await QRCode.toFile(path, content, {
    errorCorrectionLevel: "L",
    type: "png"
  })
}
