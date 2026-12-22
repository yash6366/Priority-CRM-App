# Priority CRM Android Release ProGuard / R8 Rules
-keep class com.priority.crm.BuildConfig { *; }
-keep class * extends androidx.room.RoomDatabase { *; }
-keep class net.zetetic.database.sqlcipher.** { *; }
-dontwarn net.zetetic.database.sqlcipher.**
