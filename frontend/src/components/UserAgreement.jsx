import React from "react";
import {
  Box, Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, Typography
} from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";

export const AGREEMENT_VERSION = "2026-12-01";

export function UserAgreementDialog({ open, onClose }) {
  return (
    <Dialog open={!!open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ fontWeight: 900, pr: 6 }}>
        班级小窝用户协议
        <Typography component="span" sx={{ ml: 1, fontSize: 11, color: "#8b7972", fontWeight: 700 }}>版本 {AGREEMENT_VERSION}</Typography>
        <Button onClick={onClose} sx={{ position: "absolute", right: 8, top: 8, minWidth: 36 }} aria-label="关闭">
          <CloseRoundedIcon />
        </Button>
      </DialogTitle>
      <DialogContent dividers sx={{ color: "#5f504a", fontSize: 13, lineHeight: 1.9 }}>
        <Typography component="p" sx={{ mb: 1.5, fontWeight: 700 }}>
          请在使用班级小窝前完整阅读本协议。勾选“我已阅读并同意”并登录，即表示你理解并接受以下内容。
        </Typography>

        <Typography component="h3" sx={{ mt: 2, mb: 0.5, fontWeight: 900, color: "#4f3a35" }}>一、开源项目与自愿使用</Typography>
        <Typography component="p">
          班级小窝是以 GNU Affero General Public License v3.0 only（AGPL-3.0-only）发布的公开源代码项目，不是商业服务，也不承诺持续在线、无错误或适合特定用途。你可以自行查看、审查、修改和部署代码；是否使用、如何部署以及使用后果由你自行判断和承担。项目按“现状”提供，作者和贡献者不对可用性、数据完整性或安全性作保证。如果你修改本项目并通过网络向其他用户提供服务，必须按 AGPL 第 13 条提供对应的完整源代码。
        </Typography>

        <Typography component="h3" sx={{ mt: 2, mb: 0.5, fontWeight: 900, color: "#4f3a35" }}>二、AI 辅助编写说明</Typography>
        <Typography component="p">
          本项目有大量内容由 AI 辅助编写，可能存在逻辑错误、兼容性问题、安全漏洞或其他缺陷。使用前应自行审查代码，在测试环境验证，并做好数据备份。因使用本项目造成的任何直接或间接损失，作者和贡献者不承担赔偿责任。
        </Typography>

        <Typography component="h3" sx={{ mt: 2, mb: 0.5, fontWeight: 900, color: "#4f3a35" }}>三、请勿填写个人隐私信息</Typography>
        <Typography component="p">
          请勿在作业、回声洞、日志、反馈、学生档案、教师档案或其他字段中填写身份证号、住址、手机号、银行卡、密码、健康信息等敏感个人隐私。班级名单和生日等业务数据也应遵循最小必要原则，并取得学校、教师、学生及监护人的必要授权。
        </Typography>
        <Typography component="p" sx={{ mt: 0.8, fontWeight: 800, color: "#a85232" }}>
          不要填写任何你不希望被其他使用者、服务器管理员或部署者看到的信息。开源项目不等于匿名服务，部署者可能拥有服务器和数据库的完整访问权限。
        </Typography>

        <Typography component="h3" sx={{ mt: 2, mb: 0.5, fontWeight: 900, color: "#4f3a35" }}>四、密码与账号安全</Typography>
        <Typography component="p">
          请使用不常用、独立且足够复杂的密码，不要复用你用于邮箱、支付、社交账号或其他重要软件的密码，避免其他平台泄露时影响你的重要账号。班级管理员应妥善保管服务器、数据库、班级令牌和管理员账号，不要将令牌公开分享。
        </Typography>

        <Typography component="h3" sx={{ mt: 2, mb: 0.5, fontWeight: 900, color: "#4f3a35" }}>五、使用规范</Typography>
        <Typography component="p">
          你应遵守法律法规、学校规章制度和所在地区关于未成年人及个人信息保护的要求。不得利用本项目进行非法活动、未经授权访问他人数据、骚扰、传播违法或侵权内容、攻击服务器或干扰其他用户。部署者应负责访问控制、备份、HTTPS、更新和必要的安全加固。
        </Typography>

        <Typography component="h3" sx={{ mt: 2, mb: 0.5, fontWeight: 900, color: "#4f3a35" }}>六、第三方服务</Typography>
        <Typography component="p">
          回声洞空状态可能通过浏览器请求 <a href="https://hitokoto.cn/" target="_blank" rel="noopener noreferrer">Hitokoto 一言</a> 接口获取句子，相关请求和内容受第三方服务条款约束。项目中的外部链接由你自行判断是否访问。
        </Typography>

        <Typography component="h3" sx={{ mt: 2, mb: 0.5, fontWeight: 900, color: "#4f3a35" }}>七、责任限制</Typography>
        <Typography component="p">
          在法律允许的最大范围内，作者、贡献者和维护者不对因使用或无法使用本项目导致的数据丢失、服务中断、账号泄露、隐私泄露、成绩或教学损失等承担责任。你应自行评估风险并采取备份、权限隔离和访问控制措施。
        </Typography>

        <Typography component="h3" sx={{ mt: 2, mb: 0.5, fontWeight: 900, color: "#4f3a35" }}>八、协议更新与联系</Typography>
        <Typography component="p">
          本协议可能随项目更新而调整，更新后的协议会在登录页展示。继续使用即视为接受更新内容。项目源码和问题反馈：
          <a href="https://github.com/BlueberryXIA/ClassPanel" target="_blank" rel="noopener noreferrer">BlueberryXIA/ClassPanel</a>。
        </Typography>

        <Typography component="p" sx={{ mt: 2, fontSize: 11, color: "#9a8579" }}>
          本协议是项目风险提示和使用约定，不构成法律意见；正式部署前请根据所在地区和学校要求咨询专业人士。
        </Typography>
      </DialogContent>
    </Dialog>
  );
}

export function AgreementGate({ checked, onChange, onOpen }) {
  return (
    <Box className="agreement-gate">
      <FormControlLabel
        control={<Checkbox size="small" checked={checked} onChange={(e) => onChange(e.target.checked)} />}
        label={(
          <span className="agreement-label">
            我已阅读并同意
            <button
              type="button"
              className="agreement-link"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onOpen(); }}
            >
              《用户协议》
            </button>
            ，理解本项目为开源项目、含 AI 辅助代码，需自行评估风险，并承诺不填写敏感个人隐私、使用独立密码。
          </span>
        )}
      />
    </Box>
  );
}
