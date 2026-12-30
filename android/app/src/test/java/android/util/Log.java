package android.util;

/** (ver SparseArray) */
public class Log {
    public static final int VERBOSE = 2, DEBUG = 3, INFO = 4, WARN = 5, ERROR = 6;
    private static int di(String t, String m) { System.out.println("LOG " + t + ": " + m); return 0; }
    public static int v(String t, String m) { return 0; } public static int d(String t, String m) { return 0; } public static int i(String t, String m) { return 0; }
    public static int w(String t, String m) { return di(t, m); } public static int w(String t, String m, Throwable e) { return di(t, m + " " + e); } public static int e(String t, String m) { return di(t, m); } public static int e(String t, String m, Throwable e) { return di(t, m + " " + e); }
    public static boolean isLoggable(String t, int n) { return false; }
}
