package com.englishlearning.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

import java.util.*;

/**
 * DeepSeek API 客户端（独立 Bean，使 AOP 可以拦截 callDeepSeek 调用）。
 *
 * 抽取自 AiService.callDeepSeek()，用于 AOP 切面日志拦截。
 */
@Component
public class DeepSeekClient {

    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper;

    @Value("${deepseek.api-key}")
    private String apiKey;

    @Value("${deepseek.api-url}")
    private String apiUrl;

    @Value("${deepseek.model}")
    private String model;

    @Value("${deepseek.temperature}")
    private double temperature;

    @Value("${deepseek.max-tokens}")
    private int maxTokens;

    public DeepSeekClient(RestTemplate restTemplate, ObjectMapper objectMapper) {
        this.restTemplate = restTemplate;
        this.objectMapper = objectMapper;
    }

    /**
     * 调用 DeepSeek Chat API，返回原始响应文本
     */
    public String callDeepSeek(String systemPrompt, String userMessage) {
        // 构建请求体
        Map<String, Object> requestBody = new HashMap<>();
        requestBody.put("model", model);
        requestBody.put("temperature", temperature);
        requestBody.put("max_tokens", maxTokens);

        List<Map<String, String>> messages = new ArrayList<>();
        messages.add(Map.of("role", "system", "content", systemPrompt));
        messages.add(Map.of("role", "user", "content", userMessage));
        requestBody.put("messages", messages);

        // 设置请求头
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(apiKey);

        HttpEntity<Map<String, Object>> entity = new HttpEntity<>(requestBody, headers);

        // 发送请求
        ResponseEntity<JsonNode> response = restTemplate.exchange(
                apiUrl,
                HttpMethod.POST,
                entity,
                JsonNode.class
        );

        // 解析响应
        JsonNode responseBody = response.getBody();
        if (responseBody == null) {
            throw new RuntimeException("DeepSeek API returned empty response");
        }

        // 提取 choices[0].message.content
        JsonNode choices = responseBody.get("choices");
        if (choices == null || !choices.isArray() || choices.isEmpty()) {
            throw new RuntimeException("DeepSeek API response missing choices: " + responseBody);
        }

        JsonNode message = choices.get(0).get("message");
        if (message == null) {
            throw new RuntimeException("DeepSeek API response missing message in choice");
        }

        JsonNode content = message.get("content");
        if (content == null) {
            throw new RuntimeException("DeepSeek API response missing content in message");
        }

        return content.asText();
    }
}
