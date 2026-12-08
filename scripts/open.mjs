import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

// 打开微信开发者工具（参考 @uni-helper/unh 的 devtools.open / deploy open 行为）
// 与 und open 的区别：这里不校验上传密钥，仅用于本地开发时一键打开工程
const projectPath = resolve(dirname(fileURLToPath(import.meta.url)), "..")

const cliCandidates = [
  // 允许通过环境变量指定，便于自定义安装位置
  process.env.WX_DEVTOOLS_CLI,
  // macOS
  "/Applications/wechatwebdevtools.app/Contents/MacOS/cli",
  // Windows
  "C:\\Program Files (x86)\\Tencent\\微信web开发者工具\\cli.bat",
  "C:\\Program Files\\Tencent\\微信web开发者工具\\cli.bat"
].filter(Boolean)

const cli = cliCandidates.find(path => existsSync(path))

if (!cli) {
  console.error("未找到微信开发者工具 CLI，请确认已安装开发者工具，")
  console.error("或通过环境变量 WX_DEVTOOLS_CLI 指定 cli 的绝对路径")
  process.exit(1)
}

const { status, error } = spawnSync(cli, ["open", "--project", projectPath], {
  stdio: "inherit"
})

if (error || status !== 0) {
  console.error("打开开发者工具失败，请检查：设置 → 安全设置 → 服务端口 是否已开启")
  process.exit(1)
}
