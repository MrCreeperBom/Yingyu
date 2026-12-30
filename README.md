<div align="center">
<img src="Android/reader.png" width="96" alt="映屿图标">

# 映屿视频 · Yingyu

为手机和平板设计的本地视频播放器，支持 Android 和原生 HarmonyOS。

[下载最新版本](https://github.com/MrCreeperBom/Yingyu/releases/latest) · [安装说明](#安装) · [构建指南](BUILD.md) · [反馈问题](https://github.com/MrCreeperBom/Yingyu/issues)
</div>

## 安装

| 设备 | 下载文件 | 安装方式 |
| --- | --- | --- |
| Android 8.0 及以上 | [Android 2.19 APK](https://github.com/MrCreeperBom/Yingyu/releases/download/v2.19-h1.3.39/Yingyu-Android-2.19.apk) | 下载后用系统安装程序打开，按系统提示确认 |
| 原生鸿蒙手机、平板 | [HarmonyOS 1.3.39 未签名 HAP](https://github.com/MrCreeperBom/Yingyu/releases/download/v2.19-h1.3.39/Yingyu-HarmonyOS-1.3.39-unsigned.hap) | 适合有自签环境的开发者。普通用户请等待华为公测链接 |

鸿蒙最低 API 13，当前构建仅含 ARM64。未签名 HAP 不能直接点开安装。没有自签环境时，可用 DevEco Studio 打开源码运行，详见[鸿蒙安装步骤](BUILD.md#harmonyos)。请勿向陌生网站提交签名私钥或账号密码。

## 第一次使用

1. 点播放栏的文件夹，选择视频或整个目录。安卓可以授权扫描媒体库，也可以只导入指定文件。
2. 打开视频，双击中间暂停，双击两侧跳转。左侧竖滑调亮度，右侧竖滑调音量。双指缩放并移动画面。
3. 在主控设置中调节画面位置。宽银幕视频可以把留白集中在下方，给字幕和弹幕留出空间。
4. 点字幕图标选择内嵌或外挂字幕。支持 SRT、VTT、ASS 和 SSA。调节位置时保留滑条，直接预览效果。
5. 点弹幕图标导入文件或管理在线来源。黑边足够大时，可让弹幕自动避开字幕所在的一侧。

## 其他功能

- 以文件夹管理视频，支持封面、多选、收藏、隐藏、已阅和恢复播放位置。删除本地文件会影响设备上的原文件。
- 双语字幕可切换单语，支持繁简转换、ASS 字体及特效。实际效果受字体附件和字幕格式影响。
- 识别片源动态范围信息并调节亮度。HDR、杜比视界的实际解码和显示效果取决于设备及系统支持。
- 同一局域网内配对后，两端可同步观看进度、已阅、弹幕屏蔽词和模糊匹配设置。请在两端分别准备相同视频。
- [隐私与权限](PRIVACY.md) · [第三方组件](THIRD_PARTY.md)

反馈请附设备型号、系统和应用版本、复现步骤。请勿公开设备标识、私人文件路径、账号信息或未获授权的视频。
