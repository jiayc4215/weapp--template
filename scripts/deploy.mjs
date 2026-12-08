import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import ci from "miniprogram-ci"

// 小程序上传 / 预览脚本（轻量实现，不依赖 @uni-helper/deploy）
// 用法：
//   node scripts/deploy.mjs upload  [--app-version 1.0.1] [--desc "描述"] [--robot 1]
//   node scripts/deploy.mjs preview [--desc "描述"] [--qrcode-dest preview]
const ACTIONS = ["upload", "preview"]

const USAGE = `用法：node scripts/deploy.mjs <${ACTIONS.join("|")}> [选项]

选项：
  --app-version <version>  上传版本号，默认取 package.json 的 version
  --desc <desc>            版本描述，默认使用当前时间
  --robot <number>         使用第几个 CI 机器人（1~30），默认 1
  --qrcode-dest <path>     预览二维码保存路径（目录或 .jpg 文件），默认 preview/qrcode.jpg
  --project-path <dir>     小程序工程目录，默认当前工程根目录
  -h, --help               显示帮助`

// .env 可选，用于提供 MP_WEIXIN_APPID / MP_WEIXIN_PRIVATE_KEY_PATH
try {
  process.loadEnvFile()
} catch {
  // 没有 .env 时忽略
}

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

function fail(message) {
  console.error(message)
  process.exit(1)
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    "app-version": { type: "string" },
    desc: { type: "string" },
    robot: { type: "string" },
    "qrcode-dest": { type: "string" },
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

const appid = process.env.MP_WEIXIN_APPID || projectConfig.appid
if (!appid) {
  fail("未找到 appid：请在 project.config.json 中配置，或通过 .env 的 MP_WEIXIN_APPID 提供")
}

// 上传密钥在 微信公众平台 → 开发管理 → 开发设置 → 小程序代码上传 下载
// 优先用环境变量指定，否则自动在 key/ 目录里查找
const privateKeyPath = resolvePrivateKeyPath(appid)

// 构建 npm 产物被 gitignore，新环境上传前需要先在开发者工具里构建一次
const npmDistDir = resolve(rootDir, projectConfig.miniprogramRoot || "", "miniprogram_npm")
if (!existsSync(npmDistDir)) {
  console.warn(
    `警告：未找到 ${npmDistDir}\n` + "第三方依赖将以缺失状态上传，请先在微信开发者工具中执行「工具 → 构建 npm」"
  )
}

const projectPath = values["project-path"] ? resolve(rootDir, values["project-path"]) : rootDir
const version = values["app-version"] || pkg.version || "1.0.0"
const desc = values.desc || `自动上传于 ${new Date().toLocaleString("zh-CN", { hour12: false })}`
const robot = Number(values.robot || 1)

const project = new ci.Project({
  appid,
  type: "miniProgram",
  projectPath,
  privateKeyPath,
  ignores: ["node_modules/**/*", "scripts/**/*", "key/**/*", "preview/**/*"]
})

prepare()
  .then(() => {
    console.log(`已${action === "upload" ? `上传 v${version}` : "生成预览二维码"}（${desc}）`)
  })
  .catch(error => {
    console.error(`\n${action} 失败：${error?.message || error}`)
    if (error?.errCode === 80082) {
      console.error("提示：版本号需大于或等于已上传版本，可用 --app-version 指定")
    } else if (error?.errCode === -1) {
      console.error("提示：检查 appid、上传密钥是否匹配，以及开发者工具是否已登录并开通上传权限")
    }
    process.exit(1)
  })

async function prepare() {
  if (action === "upload") {
    await ci.upload({
      project,
      version,
      desc,
      robot,
      setting: buildSetting(),
      onProgressUpdate: logProgress
    })
    return
  }

  const qrcodeDest = resolve(rootDir, values["qrcode-dest"] || "preview/qrcode.jpg")
  // miniprogram-ci 的 qrcodeOutputDest 是文件路径，传目录会报 EISDIR
  const qrcodeOutputDest = /\.[a-z]+$/iu.test(qrcodeDest) ? qrcodeDest : resolve(qrcodeDest, "qrcode.jpg")
  mkdirSync(dirname(qrcodeOutputDest), { recursive: true })
  await ci.preview({
    project,
    desc,
    robot,
    qrcodeFormat: "image",
    qrcodeOutputDest,
    setting: buildSetting(),
    onProgressUpdate: logProgress
  })
  console.log(`预览二维码已保存到：${qrcodeOutputDest}`)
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

function logProgress(task) {
  if (task && task._msg) {
    console.log(`[${task._msg}] ${task.message || ""}`)
  }
}

// 密钥查找顺序：环境变量 → key/private.appid.key → key/private.<appid>.key → key/ 下唯一的 .key 文件
function resolvePrivateKeyPath(appid) {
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
