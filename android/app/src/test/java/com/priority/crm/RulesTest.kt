package com.priority.crm
import org.junit.Assert.*
import org.junit.Test
class RulesTest {
    @Test fun httpsOnly(){assertEquals("https://crm.example.com",Rules.origin("https://crm.example.com/"));assertThrows(IllegalArgumentException::class.java){Rules.origin("http://crm.example.com")}}
    @Test fun noPathOrCredentials(){assertThrows(IllegalArgumentException::class.java){Rules.origin("https://user@crm.example.com")};assertThrows(IllegalArgumentException::class.java){Rules.origin("https://crm.example.com/login")}}
    @Test fun phoneValidation(){assertEquals("+919876543210",Rules.phone("+91 98765 43210"));assertThrows(IllegalArgumentException::class.java){Rules.phone("*123#")}}
    @Test fun indianMatching(){assertTrue(Rules.matchIndian("+91 98765 43210","9876543210"));assertFalse(Rules.matchIndian("9876543210","9876543211"))}
    @Test fun audio(){assertEquals("m4a",Rules.audioExtension("call.M4A"));assertThrows(IllegalArgumentException::class.java){Rules.audioExtension("call.exe")}}
}
