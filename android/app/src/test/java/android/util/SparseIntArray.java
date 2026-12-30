package android.util;

/** (ver SparseArray) */
public class SparseIntArray {
    private final SparseArray<Integer> m = new SparseArray<>();
    public SparseIntArray() { } public SparseIntArray(int n) { }
    public int get(int k) { return m.get(k, 0); } public int get(int k, int si) { return m.get(k, si); }
    public void put(int k, int v) { m.put(k, v); } public void append(int k, int v) { m.put(k, v); } public void delete(int k) { m.remove(k); } public void clear() { m.clear(); }
    public int size() { return m.size(); } public int keyAt(int i) { return m.keyAt(i); } public int valueAt(int i) { return m.valueAt(i); } public int indexOfKey(int k) { return m.indexOfKey(k); }
}
