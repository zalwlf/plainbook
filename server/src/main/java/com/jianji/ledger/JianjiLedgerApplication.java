package com.jianji.ledger;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

/**
 * 简记家庭账本服务端入口。
 */
@SpringBootApplication
@ConfigurationPropertiesScan
public class JianjiLedgerApplication {

    public static void main(String[] args) {
        SpringApplication.run(JianjiLedgerApplication.class, args);
    }
}
