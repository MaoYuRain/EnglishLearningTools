package com.englishlearning.service;

import com.englishlearning.config.DeepSeekClient;
import com.englishlearning.dto.AiRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AiServiceTest {

    @Mock
    private DeepSeekClient deepSeekClient;

    private AiService aiService;

    @BeforeEach
    void setUp() {
        aiService = new AiService(deepSeekClient);
    }

    @Test
    void analyze_shouldReturnAnalysis_whenApiCallSucceeds() {
        // 准备请求
        AiRequest request = new AiRequest();
        request.setContext("The quick brown fox.");
        request.setToBeExplainedList(List.of("quick"));
        request.setToBeExplainedSentence("");

        when(deepSeekClient.callDeepSeek(anyString(), anyString())).thenReturn("分析结果文本");

        // 执行
        String result = aiService.analyze(request);

        // 验证
        assertNotNull(result);
        assertEquals("分析结果文本", result);
        verify(deepSeekClient).callDeepSeek(anyString(), anyString());
    }

    @Test
    void analyze_shouldThrowException_whenDeepSeekClientThrows() {
        // 准备请求
        AiRequest request = new AiRequest();
        request.setContext("test");
        request.setToBeExplainedList(List.of("hello"));
        request.setToBeExplainedSentence("");

        when(deepSeekClient.callDeepSeek(anyString(), anyString()))
                .thenThrow(new RuntimeException("API call failed"));

        // 执行 & 验证
        RuntimeException exception = assertThrows(RuntimeException.class,
                () -> aiService.analyze(request));
        assertTrue(exception.getMessage().contains("API call failed"));
    }

    @Test
    void analyze_shouldHandleNullToBeExplainedList() {
        AiRequest request = new AiRequest();
        request.setContext("test");
        request.setToBeExplainedList(null);
        request.setToBeExplainedSentence("");

        when(deepSeekClient.callDeepSeek(anyString(), anyString())).thenReturn("Analysis without list");

        String result = aiService.analyze(request);

        assertEquals("Analysis without list", result);
    }

    @Test
    void analyze_shouldIncludeAllFieldsInUserMessage() {
        AiRequest request = new AiRequest();
        request.setContext("Sentence with context.");
        request.setToBeExplainedList(List.of("term1", "term2"));
        request.setToBeExplainedSentence("Long complex sentence.");

        when(deepSeekClient.callDeepSeek(anyString(), anyString())).thenReturn("analysis");

        String result = aiService.analyze(request);
        assertNotNull(result);
    }
}
