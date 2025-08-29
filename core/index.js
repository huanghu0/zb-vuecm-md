import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import readline from 'readline'

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 创建readline接口
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: true
});

// 配置参数
let config = {
  targetComponent: '',
  customTemplate: '',
  targetDir: path.join(process.cwd(), 'src')
};

// 存储模板行和当前步骤
let templateLines = [];
let currentStep = 0;

// 步骤定义
const steps = [
  {
    message: '请输入目标组件名称（例如：el-select-v2）：',
    validate: (input) => input.trim() !== '',
    error: '组件名称不能为空，请重新输入！',
    setValue: (input) => config.targetComponent = input.trim()
  },
  {
    message: '请输入要插入的模板内容（输入完成后，单独一行输入"EOF"结束）：',
    validate: () => templateLines.length > 0,
    error: '模板内容不能为空，请重新输入！',
    setValue: () => config.customTemplate = templateLines.join('\n')
  },
  {
    message: `请输入目标目录（默认：${config.targetDir}）：`,
    validate: (input) => {
      const dir = input.trim() ? path.resolve(input.trim()) : config.targetDir;
      return fs.existsSync(dir);
    },
    error: (input) => `目录不存在：${input.trim() || config.targetDir}，请重新输入！`,
    setValue: (input) => {
      if (input.trim()) config.targetDir = path.resolve(input.trim());
    }
  }
];

// 处理模板输入的专用函数
function handleTemplateInput() {
  // 只显示一次提示信息
  console.log(steps[1].message);

  // 持续监听输入，直到检测到EOF
  rl.on('line', (line) => {
    const input = line.trim();

    if (input === 'EOF') {
      // 验证模板内容
      if (steps[1].validate()) {
        steps[1].setValue();
        rl.removeAllListeners('line'); // 移除模板输入监听
        currentStep++; // 进入下一步
        promptStep();
      } else {
        console.log(steps[1].error);
        templateLines = []; // 清空重新输入
      }
    } else {
      // 收集模板行（保留原始输入，包括空格和缩进）
      templateLines.push(line);
    }
  });
}

// 提示当前步骤
function promptStep() {
  if (currentStep >= steps.length) {
    // 所有步骤完成，开始处理
    rl.close();
    console.log('\n配置已确认：');
    console.log('目标组件：', config.targetComponent);
    console.log('目标目录：', config.targetDir);
    console.log('模板内容：\n', config.customTemplate);
    console.log('\n开始处理文件...\n');
    startProcessing();
    return;
  }

  const step = steps[currentStep];

  // 特殊处理模板输入步骤
  if (currentStep === 1) {
    handleTemplateInput();
    return;
  }

  // 普通步骤处理
  rl.question(step.message + ' ', (input) => {
    if (step.validate(input)) {
      step.setValue(input);
      currentStep++;
      promptStep();
    } else {
      console.log(typeof step.error === 'function' ? step.error(input) : step.error);
      promptStep(); // 重新提示当前步骤
    }
  });
}

// 开始处理流程
function startProcessing() {
  traverseDir(config.targetDir);
  console.log('\n🎉 所有文件处理完成！');
}

// 递归遍历目录
function traverseDir(dir) {
  try {
    const files = fs.readdirSync(dir, { withFileTypes: true });

    for (const file of files) {
      const fullPath = path.join(dir, file.name);

      if (file.isDirectory()) {
        traverseDir(fullPath);
      } else if (file.isFile() && path.extname(file.name) === '.vue') {
        processVueFile(fullPath);
      }
    }
  } catch (error) {
    console.error(`❌ 目录遍历失败（${dir}）：`, error.message);
  }
}

// 移除注释
function removeComments(content) {
  let cleaned = content;
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');
  cleaned = cleaned.replace(/\/\/.*$/gm, '');
  cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, '');
  return cleaned;
}

// 检查是否包含有效目标组件
function hasValidTargetComponent(content) {
  const cleanedContent = removeComments(content);
  const componentRegex = new RegExp(`<${config.targetComponent}\\b`, 'i');
  return componentRegex.test(cleanedContent);
}

// 检查组件是否已包含模板
function hasComponentWithTemplate(content) {
  const cleanedContent = removeComments(content);
  const firstLine = config.customTemplate.split('\n')[0].trim();
  const escapedTemplate = escapeRegExp(firstLine);
  const regex = new RegExp(
    `<${config.targetComponent}[^>]*>[\\s\\S]*?${escapedTemplate}[\\s\\S]*?<\\/${config.targetComponent}\\s*>`,
    'i'
  );
  return regex.test(cleanedContent);
}

// 转义正则特殊字符
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 处理单个Vue文件
function processVueFile(filePath) {
  try {
    const originalContent = fs.readFileSync(filePath, 'utf8');
    let isModified = false;
    let tempContent = originalContent;

    if (!hasValidTargetComponent(originalContent)) {
      return;
    }

    if (hasComponentWithTemplate(originalContent)) {
      const cleanedContent = removeComments(originalContent);
      const componentRegex = new RegExp(`<${config.targetComponent}\\b`, 'gi');
      const allComponentCount = (cleanedContent.match(componentRegex) || []).length;

      const firstLine = config.customTemplate.split('\n')[0].trim();
      const escapedTemplate = escapeRegExp(firstLine);
      const processedRegex = new RegExp(
        `<${config.targetComponent}[^>]*>[\\s\\S]*?${escapedTemplate}`,
        'gi'
      );
      const processedComponentCount = (cleanedContent.match(processedRegex) || []).length;

      if (allComponentCount === processedComponentCount) {
        return;
      }
    }

    // 提取并替换注释
    const comments = [];
    tempContent = tempContent.replace(/<!--[\s\S]*?-->/g, (match) => {
      const idx = comments.length;
      comments.push(match);
      return `__HTML_COMMENT_${idx}__`;
    });

    tempContent = tempContent.replace(/\/\/.*$/gm, (match) => {
      const idx = comments.length;
      comments.push(match);
      return `__JS_LINE_COMMENT_${idx}__`;
    });

    tempContent = tempContent.replace(/\/\*[\s\S]*?\*\//g, (match) => {
      const idx = comments.length;
      comments.push(match);
      return `__JS_BLOCK_COMMENT_${idx}__`;
    });

    // 处理自闭合标签
    const selfClosingRegex = new RegExp(`<${config.targetComponent}([^>]*?)\/>`, 'gi');
    tempContent = tempContent.replace(selfClosingRegex, (match, attributes) => {
      const firstLine = config.customTemplate.split('\n')[0].trim();
      if (!match.includes(firstLine)) {
        isModified = true;
        return `<${config.targetComponent}${attributes}>
${config.customTemplate}
</${config.targetComponent}>`;
      }
      return match;
    });

    // 处理闭合标签
    const closedTagRegex = new RegExp(
      `<${config.targetComponent}([^/]*?)>([\\s\\S]*?)<\\/${config.targetComponent}\\s*>`,
      'gi'
    );
    tempContent = tempContent.replace(closedTagRegex, (match, attributes, innerContent) => {
      const firstLine = config.customTemplate.split('\n')[0].trim();
      if (!innerContent.includes(firstLine)) {
        isModified = true;
        return `<${config.targetComponent}${attributes}>
${config.customTemplate}
${innerContent}
</${config.targetComponent}>`;
      }
      return match;
    });

    // 恢复注释
    comments.forEach((comment, idx) => {
      tempContent = tempContent
        .replace(`__HTML_COMMENT_${idx}__`, comment)
        .replace(`__JS_LINE_COMMENT_${idx}__`, comment)
        .replace(`__JS_BLOCK_COMMENT_${idx}__`, comment);
    });

    if (isModified && tempContent !== originalContent) {
      fs.writeFileSync(filePath, tempContent, 'utf8');
      console.log(`✅ 已处理文件: ${filePath}`);
    }

  } catch (error) {
    console.error(`❌ 处理文件失败（${filePath}）：`, error.message);
  }
}

// 启动程序
promptStep();
