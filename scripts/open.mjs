import { execSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import os from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

// 打开微信开发者工具（本地开发用，不校验上传密钥）
// 安装位置自动探测：Windows 走注册表，macOS 走 /Applications 与 ~/Applications
// 如需指定 cli 路径，设置环境变量 WX_DEVTOOLS_CLI
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

const REGISTRY_TIMEOUT_MS = 5000
const APP_COMPAT_FLAGS_TIMEOUT_MS = 5000
const MACOS_APP_SUFFIX = ".app"
const WINDOWS_EXE_SUFFIX = ".exe"

const isWindows = process.platform === "win32"
const isMacOS = process.platform === "darwin"

// Windows 卸载注册表，同时兼容 32 位与 64 位安装
const WINDOWS_UNINSTALL_REGISTRY_PATHS = [
  "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*",
  "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*"
]

// 兼容性助手记录：工具被移动过时，卸载注册表可能查不到，这里作为兜底
const APP_COMPAT_FLAGS_REGISTRY_PATH =
  "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Compatibility Assistant\\Store"

/**
 * 查找软件安装目录
 *
 * 该函数支持在 Windows 和 macOS 平台上查找已安装软件的路径。
 *
 * Windows 平台查找策略：
 * 1. 首先尝试从系统卸载注册表中查找
 * 2. 如果未找到，则尝试从应用程序兼容性标志注册表中查找
 *
 * macOS 平台查找策略：
 * 1. 检查系统应用程序目录 (/Applications)
 * 2. 检查用户应用程序目录 (~/Applications)
 *
 * @param name 软件名称，包含 windows & mac 平台的不同名称
 * @returns 软件安装路径，如果未找到则返回 null
 */
function findSoftwareInstallLocation(name) {
  if (!name || typeof name !== "object") {
    return null
  }

  if (isWindows) {
    return findWindowsSoftware(name.windows)
  }

  if (isMacOS) {
    return findMacOSSoftware(name.mac)
  }

  // 不支持的平台
  return null
}

/**
 * 构建开发者工具 CLI 路径
 *
 * 根据当前平台和提供的后缀，构建完整的 CLI 工具路径。
 *
 * @param installPath 开发者工具的安装路径
 * @param suffix 包含不同平台 CLI 路径后缀的对象
 * @returns 完整的 CLI 工具路径
 */
function buildDevtoolsCliPath(installPath, suffix) {
  return join(installPath, isMacOS ? suffix.mac : suffix.windows)
}

/**
 * 在 Windows 平台上查找软件安装路径
 *
 * @param appName Windows 平台的应用程序名称
 * @returns 软件安装路径，如果未找到则返回 null
 */

function findWindowsSoftware(appName) {
  // 策略1: 查询标准卸载注册表 (Uninstall Keys)，兼容 32位 & 64位
  const installPath = findInUninstallRegistry(appName)
  if (installPath && installPath.length > 0) {
    return installPath[0]
  }

  // 策略 2：查询兼容性助手（AppCompatFlags）
  return findInAppCompatFlags(appName)
}

function findMacOSSoftware(appName) {
  const candidates = [
    // 系统应用目录
    `/Applications/${appName}${MACOS_APP_SUFFIX}`,
    // 用户应用目录
    join(os.homedir(), "Applications", `${appName}${MACOS_APP_SUFFIX}`)
  ]

  // 检查每个候选路径
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) {
        return candidate
      }
    } catch {
      // 静默处理，继续尝试下一个候选路径
    }
  }

  return null
}

/**
 * 使用 PowerShell 深度遍历 Uninstall 注册表
 * - 兼容 64位 和 32位
 * - 返回 InstallLocation 或 DisplayIcon
 * @platform Only `windows`
 */
function findInUninstallRegistry(appName) {
  const paths = WINDOWS_UNINSTALL_REGISTRY_PATHS.map(item => `"${item}"`).join(", ")
  const psScript = `
    $paths = @(${paths})
    $target = "*${appName}*"

    foreach ($path in $paths) {
      Get-ItemProperty $path -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like $target } | ForEach-Object {
        if ($_.InstallLocation) {
          Write-Output "INSTALL_LOCATION|$($_.InstallLocation)"
          exit
        }
        if ($_.DisplayIcon) {
          # 没有 InstallLocation 时，从 DisplayIcon（通常是 exe 路径）反推目录
          Write-Output "DISPLAY_ICON|$($_.DisplayIcon)"
          exit
        }
      }
    }
  `

  // 转成 base64(utf16le) 传参，避免中文与转义问题
  const encodedCommand = Buffer.from(psScript, "utf16le").toString("base64")

  try {
    const resultBuffer = execSync(`powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand "${encodedCommand}"`, {
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: REGISTRY_TIMEOUT_MS
    })
    const output = decodeGbk(resultBuffer)

    if (!output || output.trim() === "") {
      return null
    }

    const parts = output.split("|", 2)
    if (parts.length !== 2) {
      return null
    }

    const [sourceType, rawPath] = parts
    if (!rawPath) {
      return null
    }

    // 去掉可能的引号并修剪空白
    const cleanPath = rawPath.replace(/"/g, "").trim()
    if (cleanPath === "") {
      return null
    }

    if (sourceType === "INSTALL_LOCATION") {
      return [cleanPath, sourceType]
    }

    if (sourceType === "DISPLAY_ICON") {
      // 可能带命令行参数，例如 "C:\Program Files\App\app.exe,0"
      const pathOnly = cleanPath.split(",")[0].trim()
      if (pathOnly === "") {
        return null
      }
      return [dirname(pathOnly), sourceType]
    }
  } catch {
    // 静默处理错误，继续尝试其他策略
  }

  return null
}

/**
 * 在兼容性标志注册表中查找软件
 *
 * @param {string} appName 软件名称
 * @returns {string | null} exe 所在目录
 */
function findInAppCompatFlags(appName) {
  const exeFullName = `${appName}${WINDOWS_EXE_SUFFIX}`
  const cmd = `reg query "${APP_COMPAT_FLAGS_REGISTRY_PATH}" /f "${exeFullName}" /c`

  try {
    const resultBuffer = execSync(cmd, {
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: APP_COMPAT_FLAGS_TIMEOUT_MS
    })
    const result = decodeGbk(resultBuffer)

    // 匹配：C:\Folder\app.exe  REG_BINARY
    const regex = /^.*?([A-Za-z]:\\[^"]*?)\s*REG_BINARY/gm

    let match
    // 逐个校验，避免只命中子串导致取错路径
    while ((match = regex.exec(result)) !== null) {
      if (match && match[1]) {
        const fullExePath = match[1].trim()
        if (basename(fullExePath).toLowerCase() === exeFullName.toLowerCase()) {
          return dirname(fullExePath)
        }
      }
    }
  } catch {
    // 静默处理错误，继续尝试其他方法
  }

  return null
}

// Windows 命令输出默认是 GBK，Node 默认带 full-icu，可直接解码
function decodeGbk(buffer) {
  try {
    return new TextDecoder("gbk").decode(buffer)
  } catch {
    return buffer.toString("utf8")
  }
}

// 只补文件，不覆盖已有配置
function ensureJsonSync(filePath, defaults) {
  if (existsSync(filePath)) {
    return false
  }

  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, `${JSON.stringify(defaults, null, 2)}\n`)
  return true
}

// Windows 上 cli.bat 不能直接 spawn，需要经 cmd.exe 转一层
function spawnDevtools(cliPath, args) {
  const options = { stdio: "inherit", cwd: process.cwd() }

  if (isWindows && /\.(?:bat|cmd)$/iu.test(cliPath)) {
    const commandLine = [cliPath, ...args].map(item => `"${item}"`).join(" ")
    return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `"${commandLine}"`], {
      ...options,
      windowsVerbatimArguments: true
    })
  }

  return spawn(cliPath, args, options)
}

/**
 * 微信开发者工具处理器
 *
 * 负责安装位置探测、CLI 路径构建和完整的启动流程，支持 Windows 与 macOS
 */
class WechatDevtoolsHandler {
  platform = "mp-weixin"

  cliPathSuffix = {
    windows: "cli.bat",
    mac: "Contents/MacOS/cli"
  }

  devtoolsName = {
    windows: "微信开发者工具",
    mac: "wechatwebdevtools"
  }

  /**
   * 自定义配置，cliPath[platform] 可为字符串或分平台对象
   */
  config = {}

  /**
   * 安装路径，detect 时写入
   */
  installPath = null

  /**
   * 检测开发者工具是否安装
   * @returns {Promise<boolean>}
   */
  async detect() {
    // 如果已经检测过且存储了安装路径，直接返回
    if (this.installPath) {
      return true
    }
    // 检测安装路径并存储
    this.installPath = findSoftwareInstallLocation(this.devtoolsName)
    return this.installPath !== null
  }

  /**
   * 获取微信开发者工具CLI路径
   * 优先使用自定义路径，其次使用存储的安装路径和CLI路径后缀构建
   * @returns 微信开发者工具CLI路径或null
   */
  async getCliPath() {
    const customPath = this.config?.cliPath?.[this.platform]

    // 优先使用自定义路径
    if (customPath) {
      if (typeof customPath === "string") {
        return customPath
      }
      return isMacOS ? customPath.mac : customPath.windows
    }

    // 确保已检测安装路径
    if (this.installPath === null) {
      await this.detect()
    }

    if (!this.installPath) {
      return null
    }

    // 构建完整CLI路径
    return buildDevtoolsCliPath(this.installPath, this.cliPathSuffix)
  }

  /**
   * 完整的启动逻辑，包括命令构建和执行
   * @param projectPath 项目路径
   * @returns 是否成功启动
   */
  async launch(projectPath) {
    try {
      // 获取开发者工具路径
      const cliPath = await this.getCliPath()

      if (!cliPath) {
        console.error("未找到微信开发者工具，请确认已安装")
        console.error("或通过环境变量 WX_DEVTOOLS_CLI 指定 cli 的绝对路径")
        return false
      }

      if (!existsSync(cliPath)) {
        console.error(`微信开发者工具 CLI 不存在：${cliPath}`)
        console.error("请检查安装是否完整，或通过环境变量 WX_DEVTOOLS_CLI 重新指定")
        return false
      }

      const created = ensureJsonSync(join(projectPath, "project.config.json"), {
        appid: "touristappid",
        projectname: "empty"
      })
      if (created) {
        console.warn(`未找到 project.config.json，已生成游客配置：${projectPath}`)
      }

      // 构建命令，执行命令
      const childProcess = spawnDevtools(cliPath, ["open", "--project", projectPath])

      return await new Promise(resolvePromise => {
        // 监听错误事件
        childProcess.on("error", error => {
          console.error(`微信开发者工具打开失败: ${error.message}`)
          console.error("请检查开发者工具是否已安装并配置正确路径")
          resolvePromise(false)
        })

        // 监听关闭事件
        childProcess.on("close", code => {
          if (code === 0) {
            console.log(`已打开微信开发者工具：${projectPath}`)
            resolvePromise(true)
            return
          }

          console.error(`微信开发者工具打开失败，退出码: ${code}`)
          console.error("请检查开发者工具服务端口是否已开启")
          console.error("具体操作: 开发者工具 -> 设置 -> 安全设置 -> 开启服务端口")
          resolvePromise(false)
        })
      })
    } catch (error) {
      console.error(`微信开发者工具打开失败: ${error.message}`)
      return false
    }
  }
}

const handler = new WechatDevtoolsHandler()

// 允许通过环境变量覆盖 cli 路径，绝对路径或相对工程根目录均可
if (process.env.WX_DEVTOOLS_CLI) {
  handler.config = {
    cliPath: { [handler.platform]: resolve(rootDir, process.env.WX_DEVTOOLS_CLI) }
  }
}

const launched = await handler.launch(rootDir)
if (!launched) {
  process.exit(1)
}
