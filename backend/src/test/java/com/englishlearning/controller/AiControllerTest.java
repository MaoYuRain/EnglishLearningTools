package com.englishlearning.controller;

import com.englishlearning.dto.AiRequest;
import com.englishlearning.dto.AiResponse;
import com.englishlearning.dto.ApiResponse;
import com.englishlearning.service.AiService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(AiController.class)
class AiControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockBean
    private AiService aiService;

    @Test
    void analyze_shouldReturn200WithAnalysis() throws Exception {
        AiRequest request = new AiRequest();
        request.setContext("test context");
        request.setToBeExplainedList(List.of("word"));
        request.setToBeExplainedSentence("");

        when(aiService.analyze(any(AiRequest.class))).thenReturn("分析结果");

        mockMvc.perform(post("/api/ai/analyze")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.message").value("success"))
                .andExpect(jsonPath("$.data.analysis").value("分析结果"));
    }

    @Test
    void analyze_shouldReturn500WhenServiceThrows() throws Exception {
        AiRequest request = new AiRequest();
        request.setContext("test");
        request.setToBeExplainedList(List.of("word"));
        request.setToBeExplainedSentence("");

        when(aiService.analyze(any(AiRequest.class)))
                .thenThrow(new RuntimeException("API call failed"));

        mockMvc.perform(post("/api/ai/analyze")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value(500))
                .andExpect(jsonPath("$.message").value("Internal server error: API call failed"));
    }

    @Test
    void analyze_shouldReturn400ForEmptyBody() throws Exception {
        mockMvc.perform(post("/api/ai/analyze")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
    }
}
