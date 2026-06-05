package com.englishlearning.config;

import com.englishlearning.EnglishLearningApplication;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;

import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * 验证 AOP 切面 Bean 加载成功，Spring AOP 代理创建正确。
 */
@SpringBootTest(classes = EnglishLearningApplication.class)
class AiLoggingAspectTest {

    @Autowired
    private ApplicationContext applicationContext;

    @Test
    void contextLoadsWithAspect() {
        // AOP @Aspect Bean 应被 Spring 扫描并注册
        String[] aspectBeans = applicationContext.getBeanNamesForType(AiLoggingAspect.class);
        assertNotNull(aspectBeans);
        assert(aspectBeans.length > 0) : "AiLoggingAspect bean should be registered";
    }
}
