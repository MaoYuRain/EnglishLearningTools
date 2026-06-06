/**
 * Questionnaire — 英语学习画像问卷
 *
 * 流程：Step1(身份) → Step2(目标+兴趣) → Step3(英文内容+自由补充) → Summary → 决策(AI/直接映射) → 保存
 */

(function () {
  'use strict';

  // ===== State =====
  let currentStep = 1;
  const TOTAL_STEPS = 4; // Steps 1-3 + Summary

  // ===== DOM refs =====
  const $ = (id) => document.getElementById(id);

  // ===== Label maps for summary display =====
  const LABELS = {
    q1: { student: '学生', professional: '职场人士', other: '其他 / 自由学习者', skip: '未指定' },
    q2a: { middle: '初中', high: '高中', college: '大学', graduate: '研究生及以上' },
    q3: {
      daily: '日常交流 / 生活英语', exam: '考试准备', work: '职场沟通',
      academic: '学术英语', general: '综合提升',
    },
    q4: {
      sports: '运动', gaming: '游戏', reading: '阅读', movies: '影视',
      music: '音乐', travel: '旅行 / 户外', cooking: '烹饪 / 美食', none: '不太有固定爱好',
    },
    q5: {
      tech: '技术文档 / 编程', finance: '财经 / 商业新闻', social: '社交媒体',
      entertainment: '影视 / 游戏', academic: '学术论文 / 教材',
      reading: '小说 / 博客', rarely: '很少接触英文内容',
    },
  };

  // ===== Collect answers from DOM =====
  function collectAnswers() {
    const q1Checks = document.querySelectorAll('#q1 input[type="checkbox"]:checked');
    const q1Values = Array.from(q1Checks).map(c => c.value);

    const q2a = document.querySelector('input[name="q2a"]:checked');

    const q2bChecks = document.querySelectorAll('#q2b input[type="checkbox"]:checked');
    const q2bValues = Array.from(q2bChecks).map(c => c.value);
    const q2bOther = $('q2bOther').value.trim();

    const q3Checks = document.querySelectorAll('#q3 input[type="checkbox"]:checked');
    const q4Checks = document.querySelectorAll('#q4 input[type="checkbox"]:checked');
    const q5Checks = document.querySelectorAll('#q5 input[type="checkbox"]:checked');

    return {
      q1: q1Values.length > 0 ? q1Values : ['skip'],
      q2a: q2a ? q2a.value : '',
      q2b: q2bValues.includes('other') && q2bOther ? ['other:' + q2bOther] : q2bValues,
      q3: Array.from(q3Checks).map(c => c.value),
      q4: Array.from(q4Checks).map(c => c.value),
      q5: Array.from(q5Checks).map(c => c.value),
      q6: $('q6').value.trim(),
    };
  }

  // ===== Build readable profile text for storage =====
  function buildProfileText(answers, profile) {
    const identity = profile.user_identity || '英语学习者';
    const goal = profile.user_goal || '';
    const preferences = profile.user_preferences || '';
    return [
      '- 身份：' + identity,
      goal ? '- 目标：' + goal : '',
      preferences ? '- 偏好：' + preferences : '',
    ].filter(Boolean).join('\n');
  }

  // ===== Direct mapping (no AI call) =====
  function directMapping(answers) {
    let scene_type = 'base';
    let user_identity = '英语学习者';
    let user_goal = '提高日常英语能力';
    let user_preferences = '';

    const isStudent = answers.q1.includes('student');
    const isProfessional = answers.q1.includes('professional');
    const isOther = answers.q1.includes('other') || answers.q1.includes('skip');

    if (isStudent && isProfessional) {
      // Both identities: use professional scene (Work + Life fields), describe both
      scene_type = 'professional';
      const stage = answers.q2a ? { middle: '初中生', high: '高中生', college: '大学生', graduate: '研究生' }[answers.q2a] || '' : '';
      const industries = (answers.q2b || []).map(v => {
        if (v.startsWith('other:')) return v.replace('other:', '');
        const map = { tech: '科技', finance: '金融', consulting: '咨询', medical: '医疗', education: '教育', manufacturing: '制造业', media: '传媒', legal: '法律', government: '政府/非营利' };
        return map[v] || v;
      }).filter(Boolean);
      const parts = [];
      if (stage) parts.push(stage);
      if (industries.length) parts.push(industries.join('、'));
      parts.push('从业者');
      user_identity = parts.join('');
      user_goal = '提升英语能力，兼顾学业与职场';

    } else if (isStudent) {
      scene_type = 'student';
      const stageMap = { middle: '初中生', high: '高中生', college: '大学生', graduate: '研究生' };
      user_identity = answers.q2a && stageMap[answers.q2a] ? stageMap[answers.q2a] : '学生';
      user_goal = '提高英语水平，应对学业需求';

    } else if (isProfessional) {
      scene_type = 'professional';
      const industries = (answers.q2b || []).map(v => {
        if (v.startsWith('other:')) return v.replace('other:', '');
        const map = { tech: '科技', finance: '金融', consulting: '咨询', medical: '医疗', education: '教育', manufacturing: '制造业', media: '传媒', legal: '法律', government: '政府/非营利' };
        return map[v] || v;
      }).filter(Boolean);
      const parts = industries.length ? [industries.join('、'), '从业者'] : ['职场人士'];
      user_identity = parts.join('');
      user_goal = '提升职场英语能力';

    } else {
      scene_type = 'base';
      user_identity = '英语学习者';
      user_goal = '提高日常英语能力';
    }

    // Build preferences from Q4/Q5 if available
    const hobbies = (answers.q4 || []).map(v => LABELS.q4[v]).filter(Boolean);
    const content = (answers.q5 || []).map(v => LABELS.q5[v]).filter(Boolean);
    const prefParts = [];
    if (hobbies.length) prefParts.push('兴趣：' + hobbies.join('、'));
    if (content.length) prefParts.push('英文接触：' + content.join('、'));

    const defaults = {
      base: '从日常场景入手，简单高效',
      student: '系统化学习，结合课堂内容',
      professional: '实用导向，高效学习',
    };
    user_preferences = prefParts.length ? prefParts.join('；') : (defaults[scene_type] || defaults.base);

    return {
      scene_type,
      profile: { user_identity, user_goal, user_preferences },
    };
  }

  // ===== Check if AI analysis is needed =====
  function needsAiAnalysis(answers) {
    // Q3/Q4/Q5/Q6 any answered → call AI
    return answers.q3.length > 0 || answers.q4.length > 0 ||
           answers.q5.length > 0 || answers.q6.length > 0;
  }

  // ===== Scene label for display =====
  function sceneLabel(sceneType) {
    const map = { base: '基础版', student: '学生版', professional: '职场人士' };
    return map[sceneType] || '基础版';
  }

  // ===== Step navigation =====
  function showStep(step) {
    // Hide all steps
    document.querySelectorAll('.step').forEach(el => el.classList.remove('active'));
    const stepEl = $('step' + step);
    if (stepEl) stepEl.classList.add('active');

    currentStep = step;
    const progress = ((step - 1) / (TOTAL_STEPS - 1)) * 100;
    $('progressFill').style.width = progress + '%';

    if (step <= 3) {
      $('stepIndicator').textContent = '步骤 ' + step + ' / 3';
    } else {
      $('stepIndicator').textContent = '确认信息';
    }

    // Buttons visibility
    $('btnBack').style.visibility = step > 1 ? 'visible' : 'hidden';
    $('btnSkip').classList.toggle('hidden', step >= 4);
    $('btnNext').classList.toggle('hidden', step >= 4);
    $('btnConfirm').classList.toggle('hidden', step < 4);

    // Update summary if on summary step
    if (step === 4) {
      updateSummary();
    }
  }

  // ===== Navigate next =====
  function goNext() {
    if (currentStep === 1) {
      const checked = Array.from(document.querySelectorAll('#q1 input[type="checkbox"]:checked'))
        .map(c => c.value);
      const hasStudent = checked.includes('student');
      const hasProfessional = checked.includes('professional');

      if (checked.length === 0) {
        // Nothing checked → skip to step 2
        $('q2aBlock').classList.add('hidden');
        $('q2bBlock').classList.add('hidden');
      } else {
        $('q2aBlock').classList.toggle('hidden', !hasStudent);
        $('q2bBlock').classList.toggle('hidden', !hasProfessional);

        // If student is checked but Q2a not answered yet, stay on step 1
        if (hasStudent && !document.querySelector('input[name="q2a"]:checked')) {
          return;
        }
        // Force show Q2 blocks if checked
        if (hasStudent) $('q2aBlock').classList.remove('hidden');
        if (hasProfessional) $('q2bBlock').classList.remove('hidden');
      }
    }
    if (currentStep < 4) showStep(currentStep + 1);
  }

  // ===== Navigate back =====
  function goBack() {
    if (currentStep > 1) {
      showStep(currentStep - 1);
      // Re-show Q2 blocks if on step 1
      if (currentStep === 1) {
        const checked = Array.from(document.querySelectorAll('#q1 input[type="checkbox"]:checked'))
          .map(c => c.value);
        $('q2aBlock').classList.toggle('hidden', !checked.includes('student'));
        $('q2bBlock').classList.toggle('hidden', !checked.includes('professional'));
      }
    }
  }

  // ===== Skip current step =====
  function goSkip() {
    if (currentStep < 3) {
      showStep(currentStep + 1);
    } else if (currentStep === 3) {
      showStep(4); // go to summary
    }
  }

  // ===== Update summary page =====
  function updateSummary() {
    const answers = collectAnswers();

    const isStudent = answers.q1.includes('student');
    const isProfessional = answers.q1.includes('professional');
    const isOther = answers.q1.includes('other') || answers.q1.includes('skip');

    // Identity
    const idParts = [];
    if (isStudent) idParts.push('学生');
    if (isProfessional) idParts.push('职场人士');
    if (isOther && !isStudent && !isProfessional) idParts.push('自由学习者');
    if (idParts.length === 0) idParts.push('未指定');
    $('summaryIdentity').textContent = idParts.join(' + ');

    // Detail
    const detailParts = [];
    if (isStudent && answers.q2a) {
      detailParts.push(LABELS.q2a[answers.q2a] || '');
    }
    if (isProfessional) {
      const inds = answers.q2b.map(v => {
        if (v.startsWith('other:')) return v.replace('other:', '');
        const map = { tech: '科技', finance: '金融', consulting: '咨询', medical: '医疗', education: '教育', manufacturing: '制造业', media: '传媒', legal: '法律', government: '政府/非营利' };
        return map[v] || v;
      }).filter(Boolean);
      if (inds.length) detailParts.push('行业：' + inds.join('、'));
    }
    $('summaryDetail').textContent = detailParts.length ? detailParts.join(' | ') : '—';

    // Goals
    const goals = answers.q3.map(v => LABELS.q3[v]).filter(Boolean);
    $('summaryGoals').textContent = goals.length ? goals.join('、') : '未指定';

    // Hobbies
    const hobbies = answers.q4.map(v => LABELS.q4[v]).filter(Boolean);
    $('summaryHobbies').textContent = hobbies.length ? hobbies.join('、') : '未指定';

    // Content
    const content = answers.q5.map(v => LABELS.q5[v]).filter(Boolean);
    $('summaryContent').textContent = content.length ? content.join('、') : '未指定';

    // Free text
    $('summaryFree').textContent = answers.q6 || '未填写';
  }

  // ===== Confirm and save =====
  async function confirmAndSave() {
    const answers = collectAnswers();
    const statusEl = $('saveStatus');
    const overlay = document.getElementById('loadingOverlay') || createLoadingOverlay();
    overlay.classList.add('active');

    try {
      let result;

      if (needsAiAnalysis(answers)) {
        // Need AI analysis
        statusEl.textContent = 'AI 正在分析你的画像...';
        statusEl.className = 'status loading';

        // Build input text for AI analysis
        const inputText = buildAnalysisInput(answers);

        // Call AI analysis
        result = await ELT_API.callProfileAnalysis(inputText);
      } else {
        // Direct mapping
        result = directMapping(answers);
      }

      // Save to storage
      const profileText = buildProfileText(answers, result.profile);
      await chrome.storage.sync.set({
        userScene: result.scene_type,
        userProfile: profileText,
        onboardingComplete: true,
      });

      overlay.classList.remove('active');
      statusEl.textContent = '✅ 画像已保存！即将返回设置页...';
      statusEl.className = 'status success';

      // Redirect back to options
      setTimeout(() => {
        window.location.href = chrome.runtime.getURL('options/options.html');
      }, 1500);

    } catch (err) {
      overlay.classList.remove('active');
      statusEl.textContent = '❌ 保存失败: ' + (err.message || '未知错误');
      statusEl.className = 'status error';
      console.error('Questionnaire save error:', err);
    }
  }

  // ===== Build analysis input text from answers =====
  function buildAnalysisInput(answers) {
    const parts = [];

    const isStudent = answers.q1.includes('student');
    const isProfessional = answers.q1.includes('professional');

    const idLabels = [];
    if (isStudent) idLabels.push('学生');
    if (isProfessional) idLabels.push('职场人士');
    if (answers.q1.includes('other')) idLabels.push('其他');
    parts.push('Q1: ' + (idLabels.length > 0 ? idLabels.join(' + ') : '未回答'));

    if (isStudent && answers.q2a) {
      parts.push('Q2a: ' + (LABELS.q2a[answers.q2a] || ''));
    }
    if (isProfessional) {
      const inds = answers.q2b.map(v => {
        if (v.startsWith('other:')) return v.replace('other:', '');
        const map = { tech: '科技', finance: '金融', consulting: '咨询', medical: '医疗', education: '教育', manufacturing: '制造业', media: '传媒', legal: '法律', government: '政府/非营利' };
        return map[v] || v;
      }).filter(Boolean);
      if (inds.length) parts.push('Q2b: ' + inds.join(', '));
    }
    if (answers.q3.length) {
      parts.push('Q3: ' + answers.q3.map(v => LABELS.q3[v]).join(', '));
    }
    if (answers.q4.length) {
      parts.push('Q4: ' + answers.q4.map(v => LABELS.q4[v]).join(', '));
    }
    if (answers.q5.length) {
      parts.push('Q5: ' + answers.q5.map(v => LABELS.q5[v]).join(', '));
    }
    if (answers.q6) {
      parts.push('Q6: ' + answers.q6);
    }
    return parts.join('\n');
  }

  // ===== Loading overlay =====
  function createLoadingOverlay() {
    const div = document.createElement('div');
    div.id = 'loadingOverlay';
    div.className = 'loading-overlay active';
    div.innerHTML = '<div class="spinner"></div><div class="loading-text" id="loadingText">正在分析你的画像...</div>';
    document.body.appendChild(div);
    return div;
  }

  // ===== Q1 change handler — show/hide branches =====
  function initQ1Listener() {
    document.querySelectorAll('#q1 input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', function () {
        const checked = Array.from(document.querySelectorAll('#q1 input[type="checkbox"]:checked'))
          .map(c => c.value);
        const hasStudent = checked.includes('student');
        const hasProfessional = checked.includes('professional');

        $('q2aBlock').classList.toggle('hidden', !hasStudent);
        $('q2bBlock').classList.toggle('hidden', !hasProfessional);
      });
    });
  }

  // ===== Init =====
  document.addEventListener('DOMContentLoaded', function () {
    initQ1Listener();

    // Show step 1
    showStep(1);

    // Navigation
    $('btnNext').addEventListener('click', goNext);
    $('btnBack').addEventListener('click', goBack);
    $('btnSkip').addEventListener('click', goSkip);
    $('btnConfirm').addEventListener('click', confirmAndSave);

    // Keyboard: Enter on step 1-3 advances
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && currentStep <= 3) {
        e.preventDefault();
        goNext();
      }
    });
  });

})();
