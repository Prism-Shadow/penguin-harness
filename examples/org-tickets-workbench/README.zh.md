# 组织工单

这是一个读取项目现有组织工单的工作台。它不安装服务器插件，不新建组织，也不另存一份工单。

本示例直接使用已有工作台页面 SDK，不依赖 Browser-First。请管理员开启公司模式。
选择你有权访问的项目，项目内需要已有组织和能进行对话的 Agent。

在仓库根目录打包已提交的示例：

```
git archive --format=zip --prefix=org-tickets/ -o org-tickets-v1.0.1.zip HEAD:examples/org-tickets-workbench
```

标准视图下，在 **Agent 设置 → 插件 → 工作台 → 导入工作台** 选择 ZIP，随后点击 **组织工单** 旁的 **打开**。

选择已有组织并新建工单。打开工单，将状态改为 **In progress**，再用 **Add progress** 写入进度。关闭并重新打开工作台，选择这条工单查看记录。在 Agent 设置中移除工作台不会删除组织的工单。
