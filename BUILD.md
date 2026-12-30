# 本地构建与安装

## HarmonyOS

1. 下载版本页的 Source code (zip)，解压至英文目录，在 DevEco Studio 中打开 HarmonyOS 子目录。安装项目所需的 HarmonyOS SDK 26.0.1 和 Native 工具链，等待依赖同步。
2. 使用自己的华为开发者账号登录，在 File → Project Structure → Project → Signing Configs 中为 default 配置自动调试签名。按提示选择已连接的开发设备。不同版本的工具菜单可能略有差异。
3. 在设备上启用开发者模式和 USB 调试，连接电脑并确认授权。选择 entry 和目标设备，点击 Run。调试签名仅适用于已获授权的设备。
4. 已有自签工具的开发者也可直接使用未签名 HAP。包名为 local.mintfloat.yingyu，须使用与包名和设备匹配的证书及 Profile。签名后可用 hdc install -r 跟上签名文件路径安装。
5. 更换签名可能无法覆盖旧版本。请先备份需要保留的资料。不要提交本机签名配置。

## Android

构建脚本使用 Windows、Python 3、cryptography 和 JDK。设置 JAVA_HOME 指向 JDK，设置 VIDEO_ANDROID_TOOLS 指向含 Android SDK 的 android.jar 和 r8-8.3.37.jar 的目录。使用 PowerShell 进入 Android 目录后运行

~~~powershell
python -m pip install cryptography
python build.py
~~~

脚本生成黑边可调播放器.apk，首次运行会生成本机签名密钥和证书。请妥善保管，后续覆盖安装需要沿用同一签名。自行编译的包和发布页签名不同。
