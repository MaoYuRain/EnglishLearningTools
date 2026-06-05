package com.englishlearning.config;

import com.englishlearning.dto.AiRequest;
import com.englishlearning.dto.AiResponse;
import com.englishlearning.dto.ApiResponse;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * AI 分析全链路日志切面。
 *
 * 拦截 4 个关键节点，记录实际内容（用于 prompt 调试与项目改进）：
 * 1. 前端入参          AiController.analyze()         → AiRequest { context, list, sentence }
 * 2. 组装给 AI 的请求   DeepSeekClient.callDeepSeek()  → systemPrompt + userMessage 实际内容
 * 3. AI 原始响应        DeepSeekClient.callDeepSeek()  → DeepSeek 返回的完整 analysis
 * 4. 后端出参          AiController.analyze()         → 响应状态 + 内容长度 + 耗时
 */
@Aspect
@Component
public class AiLoggingAspect {

    private static final Logger log = LoggerFactory.getLogger(AiLoggingAspect.class);

    /** 单条日志最大字符数（防止单行撑爆日志文件） */
    private static final int MAX_LOG_LENGTH = 3_000;

    /**
     * 1 + 4: 拦截 Controller — 请求入参 + 响应出参
     */
    @Around("execution(* com.englishlearning.controller.AiController.analyze(..))")
    public Object aroundControllerAnalyze(ProceedingJoinPoint pjp) throws Throwable {
        // ── Node 1: 前端入参 ──
        AiRequest request = (AiRequest) pjp.getArgs()[0];
        log.info("[1/4 前端入参] context={}, toBeExplainedList={}, toBeExplainedSentence={}",
                request.getContext(), request.getToBeExplainedList(), request.getToBeExplainedSentence());

        long start = System.currentTimeMillis();
        Object result = pjp.proceed();
        long elapsed = System.currentTimeMillis() - start;

        // ── Node 4: 后端出参 ──
        if (result instanceof ApiResponse<?> apiResponse) {
            Object data = apiResponse.getData();
            String analysis = (data instanceof AiResponse aiResponse) ? aiResponse.getAnalysis() : null;
            int length = analysis != null ? analysis.length() : 0;
            log.info("[4/4 后端出参] code={}, analysis length={} chars, elapsed={}ms",
                    apiResponse.getCode(), length, elapsed);
        } else {
            log.info("[4/4 后端出参] elapsed={}ms", elapsed);
        }

        return result;
    }

    /**
     * 2 + 3: 拦截 DeepSeekClient — 组装给 AI 的请求 + AI 原始响应
     */
    @Around("execution(* com.englishlearning.config.DeepSeekClient.callDeepSeek(..))")
    public Object aroundCallDeepSeek(ProceedingJoinPoint pjp) throws Throwable {
        String systemPrompt = (String) pjp.getArgs()[0];
        String userMessage = (String) pjp.getArgs()[1];

        // ── Node 2: 组装给 AI 的请求 ──
        String sp = systemPrompt != null ? systemPrompt : "";
        String um = userMessage != null ? userMessage : "";
        log.info("[2/4 AI 请求] systemPrompt ({} chars):\n{}", sp.length(), truncate(sp));
        log.info("[2/4 AI 请求] userMessage ({} chars):\n{}", um.length(), truncate(um));

        long start = System.currentTimeMillis();
        String result;
        try {
            result = (String) pjp.proceed();
        } catch (Exception e) {
            log.error("[3/4 AI 响应] DeepSeek API 调用失败: {}", e.getMessage(), e);
            throw e;
        }
        long elapsed = System.currentTimeMillis() - start;

        // ── Node 3: AI 原始响应 ──
        if (result == null) {
            log.warn("[3/4 AI 响应] DeepSeek 返回 null");
        } else {
            log.info("[3/4 AI 响应] ({} chars, {}ms):\n{}", result.length(), elapsed, truncate(result));
        }

        return result;
    }

    /** 截断长字符串，防止单行日志过大 */
    private static String truncate(String s) {
        if (s == null) return "null";
        return s.length() <= MAX_LOG_LENGTH ? s : s.substring(0, MAX_LOG_LENGTH) + "\n...(truncated, total " + s.length() + " chars)";
    }
}
