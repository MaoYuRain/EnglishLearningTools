package com.englishlearning.controller;

import com.englishlearning.dto.AiRequest;
import com.englishlearning.dto.AiResponse;
import com.englishlearning.dto.ApiResponse;
import com.englishlearning.service.AiService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/ai")
public class AiController {

    @Autowired
    private AiService aiService;

    @PostMapping("/analyze")
    public ApiResponse<AiResponse> analyze(@RequestBody AiRequest request) {
        String analysis = aiService.analyze(request);
        return ApiResponse.success(new AiResponse(analysis));
    }
}
