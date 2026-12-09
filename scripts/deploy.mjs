import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import { logger } from "./utils/logger.js"
import { loadPackage } from "./utils/npm.js"
import { generateQrcodeImageFile, printQrcode2Terminal, readQrcodeImageContent } from "./utils/qrcode.js"

// 小程序上传 / 预览脚本
// 流程沿用 @uni-helper/deploy 的 WeappCI：init（建 Project） → upload / preview → 输出二维码与产物体积
// 不提供 open（打开开发者工具见 scripts/open.mjs），不用 class 写法
// 用法：
//   node scripts/deploy.mjs upload  [--app-version 1.0.1] [--desc "描述"] [--robot 1]
//   node scripts/deploy.mjs preview [--desc "描述"] [--qrcode-dest preview/qrcode.jpg]
const ACTIONS = ["upload", "preview"]

const USAGE = `用法：node scripts/deploy.mjs <${ACTIONS.join("|")}> [选项]

选项：
  --app-version <version>        上传版本号，默认取 package.json 的 version
  --desc <desc>                  版本描述，默认使用当前时间
  --robot <number>               使用第几个 CI 机器人（1~30），默认 1
  --qrcode-dest <path>           预览二维码保存位置（目录或图片文件），默认 preview/qrcode.jpg
  --upload-qrcode-dest <path>    体验版二维码保存位置（目录或图片文件），默认 preview/experience-qrcode.png
  --project-path <dir>           小程序工程目录，默认当前工程根目录
  -h, --help                     显示帮助`

// .env 可选，用于提供 MP_WEIXIN_APPID / MP_WEIXIN_PRIVATE_KEY_PATH
try {
  process.loadEnvFile()
} catch {
  // 没有 .env 时忽略
}

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    "app-version": { type: "string" },
    desc: { type: "string" },
    robot: { type: "string" },
    "qrcode-dest": { type: "string" },
    "upload-qrcode-dest": { type: "string" },
    "project-path": { type: "string" }
  }
})

if (values.help) {
  console.log(USAGE)
  process.exit(0)
}

const action = positionals[0] || "upload"
if (!ACTIONS.includes(action)) {
  fail(`不支持的动作：${action}\n\n${USAGE}`)
}

const projectConfig = JSON.parse(readFileSync(resolve(rootDir, "project.config.json"), "utf8"))
const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8"))

// 对应 WeappCI 的 this.label
const label = "mp-weixin"

const appid = process.env.MP_WEIXIN_APPID || projectConfig.appid
if (!appid) {
  fail("未找到 appid：请在 project.config.json 中配置，或通过 .env 的 MP_WEIXIN_APPID 提供")
}

const projectPath = values["project-path"] ? resolve(rootDir, values["project-path"]) : rootDir
const version = values["app-version"] || pkg.version || "1.0.0"
const desc = values.desc || `自动上传于 ${new Date().toLocaleString("zh-CN", { hour12: false })}`
const robot = Number(values.robot || 1)

// 构建 npm 产物被 gitignore，新环境上传前需要先在开发者工具里构建一次
const npmDistDir = resolve(rootDir, projectConfig.miniprogramRoot || "", "miniprogram_npm")
if (!existsSync(npmDistDir)) {
  logger.warn(`未找到 ${npmDistDir}\n第三方依赖将以缺失状态上传，请先在微信开发者工具中执行「工具 → 构建 npm」`)
}

try {
  const { ci, project } = initProject()

  const result = action === "upload" ? await upload(ci, project) : await preview(ci, project)

  if (!result.success) {
    process.exit(1)
  }
} catch (error) {
  logger.error(`${action} 失败：${toError(error).message}`)
  logErrorHints(error)
  process.exit(1)
}

/** 初始化：校验工程目录、载入 miniprogram-ci、读取密钥并创建 Project（对应 WeappCI.init） */
function initProject() {
  assertProjectPath()

  const ci = loadCi()

  // 与 WeappCI 一致：把密钥内容直接交给 Project，而不是密钥路径
  const privateKey = readFileSync(resolvePrivateKeyPath(), "utf8")

  const project = new ci.Project({
    appid,
    type: "miniProgram",
    projectPath,
    privateKey,
    ignores: ["node_modules/**/*", "scripts/**/*", "key/**/*", "preview/**/*"]
  })

  return { ci, project }
}

/** 上传体验版（对应 WeappCI.upload） */
async function upload(ci, project) {
  try {
    logger.start(`上传体验版代码到${label}后台`)
    logger.info(`本次上传版本号为："${version}"，上传描述为："${desc}"`)

    const uploadResult = await ci.upload({
      project,
      version,
      desc,
      robot,
      setting: buildSetting()
    })

    logPackageInfo(uploadResult)

    // 体验码规则：https://open.weixin.qq.com/sns/getexpappinfo?appid=xxx&path=入口路径.html#wechat-redirect
    const qrContent = `https://open.weixin.qq.com/sns/getexpappinfo?appid=${appid}#wechat-redirect`
    const qrCodeLocalPath = toQrcodeFile(values["upload-qrcode-dest"], "preview/experience-qrcode.png")

    try {
      await printQrcode2Terminal(qrContent)
      mkdirSync(dirname(qrCodeLocalPath), { recursive: true })
      await generateQrcodeImageFile(qrCodeLocalPath, qrContent)
      logger.info(`体验版二维码已生成，存储在："${qrCodeLocalPath}"，二维码内容是："${qrContent}"`)
      logger.info('可能需要您前往微信后台，将当前上传版本设置为"体验版"')
      logger.info('若本次上传的 robot 机器人和上次一致，并且之前已经在微信后台设置其为"体验版"，则本次无需再次设置')
    } catch (error) {
      logger.error(`体验二维码生成失败：${toError(error).message}`)
    }

    return createResult("upload", { qrCodeContent: qrContent, qrCodeLocalPath })
  } catch (error) {
    logger.error(`上传失败 ${new Date().toLocaleString()}\n${toError(error).message}`)
    logErrorHints(error)
    return createResult("upload", { success: false, error: toError(error) })
  }
}

/** 上传开发版并预览（对应 WeappCI.preview） */
async function preview(ci, project) {
  const qrCodeLocalPath = toQrcodeFile(values["qrcode-dest"], "preview/qrcode.jpg")

  try {
    logger.start(`上传开发版代码到${label}后台并预览`)
    logger.info(`本次预览版本号为："${version}"`)

    // miniprogram-ci 的 qrcodeOutputDest 是文件路径，传目录会报 EISDIR
    mkdirSync(dirname(qrCodeLocalPath), { recursive: true })

    const uploadResult = await ci.preview({
      project,
      version,
      desc,
      robot,
      setting: buildSetting(),
      qrcodeFormat: "image",
      qrcodeOutputDest: qrCodeLocalPath
    })

    logPackageInfo(uploadResult)

    let qrContent = ""
    try {
      qrContent = await readQrcodeImageContent(qrCodeLocalPath)
      await printQrcode2Terminal(qrContent)
      logger.info(`预览二维码已生成，存储在："${qrCodeLocalPath}"，二维码内容是：${qrContent}`)
    } catch (error) {
      logger.error(`获取预览二维码失败：${toError(error).message}`)
    }

    return createResult("preview", { qrCodeContent: qrContent, qrCodeLocalPath })
  } catch (error) {
    logger.error(`预览失败 ${new Date().toLocaleString()}\n${toError(error).message}`)
    logErrorHints(error)
    return createResult("preview", { success: false, error: toError(error) })
  }
}

/** 统一的结果结构（对应 BaseCI 的 previewResult / uploadResult / failureResult） */
function createResult(resultAction, extra = {}) {
  return {
    platform: label,
    action: resultAction,
    success: true,
    version,
    desc,
    projectPath,
    ...extra
  }
}

/** 输出产物体积信息 */
function logPackageInfo(uploadResult) {
  if (!uploadResult?.subPackageInfo) {
    return
  }

  const allPackageInfo = uploadResult.subPackageInfo.find(item => item.name === "__FULL__")
  const mainPackageInfo = uploadResult.subPackageInfo.find(item => item.name === "__APP__")

  if (!allPackageInfo) {
    return
  }

  const extInfo = `本次上传 ${(allPackageInfo.size / 1024).toFixed(2)}kb${
    mainPackageInfo ? `，其中主包 ${(mainPackageInfo.size / 1024).toFixed(2)}kb` : ""
  }`

  logger.success(extInfo)
}

// 与 project.config.json 的编译设置保持一致
function buildSetting() {
  const { setting = {} } = projectConfig
  return {
    es6: setting.es6 ?? true,
    minifyJS: setting.minified ?? true,
    minifyWXSS: setting.minifyWXSS ?? true,
    minifyWXML: setting.minifyWXML ?? true,
    uploadWithSourceMap: setting.uploadWithSourceMap ?? true
  }
}

// 参数既可能是目录也可能是文件：不带扩展名时按目录处理，补上默认文件名
function toQrcodeFile(value, defaultRelative) {
  const target = resolve(rootDir, value || defaultRelative)

  if (/\.[a-z]+$/iu.test(target)) {
    return target
  }

  return resolve(target, defaultRelative.split("/").pop())
}

function assertProjectPath() {
  if (!existsSync(projectPath) || !statSync(projectPath).isDirectory()) {
    throw new Error(`小程序工程目录不存在：${projectPath}`)
  }
}

// miniprogram-ci 体积较大且并非必装，运行时解析，缺失时给出明确提示
function loadCi() {
  try {
    return loadPackage("miniprogram-ci", rootDir)
  } catch (error) {
    throw new Error("请安装依赖 miniprogram-ci 后重试：\n  pnpm add -D miniprogram-ci", { cause: toError(error) })
  }
}

// 密钥查找顺序：环境变量 → key/private.appid.key → key/private.<appid>.key → key/ 下唯一的 .key 文件
function resolvePrivateKeyPath() {
  if (process.env.MP_WEIXIN_PRIVATE_KEY_PATH) {
    const customPath = resolve(rootDir, process.env.MP_WEIXIN_PRIVATE_KEY_PATH)
    if (existsSync(customPath)) return customPath
    fail(`MP_WEIXIN_PRIVATE_KEY_PATH 指向的文件不存在：${customPath}`)
  }

  const keyDir = resolve(rootDir, "key")
  const candidates = [
    resolve(keyDir, "private.appid.key"),
    resolve(keyDir, `private.${appid}.key`),
    resolve(keyDir, "private.key")
  ]
  const found = candidates.find(existsSync)
  if (found) return found

  const keyFiles = existsSync(keyDir) ? readdirSync(keyDir).filter(name => name.endsWith(".key")) : []
  if (keyFiles.length === 1) return resolve(keyDir, keyFiles[0])
  if (keyFiles.length > 1) {
    fail(
      `key/ 目录下有多个密钥文件，无法确定使用哪个：\n${keyFiles.join("\n")}\n` +
        "请用 .env 的 MP_WEIXIN_PRIVATE_KEY_PATH 指定"
    )
  }

  fail(
    `未找到上传密钥：请把从微信公众平台下载的密钥放到 ${keyDir}（任意 .key 文件名即可），\n` +
      "或用 .env 的 MP_WEIXIN_PRIVATE_KEY_PATH 指定位置"
  )
}

function logErrorHints(error) {
  if (error?.errCode === 80082) {
    logger.info("提示：版本号需大于或等于已上传版本，可用 --app-version 指定")
  } else if (error?.errCode === -1) {
    logger.info("提示：检查 appid、上传密钥是否匹配，以及开发者工具是否已登录并开通上传权限")
  }
}

function toError(error) {
  return error instanceof Error ? error : new Error(String(error))
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
