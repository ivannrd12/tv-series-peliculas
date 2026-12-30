package android.util;

/** (ver SparseArray) */
public class SparseBooleanArray {
    private final SparseArray<Boolean> m = new SparseArray<>();
    public SparseBooleanArray() { } public SparseBooleanArray(int n) { }
    public boolean get(int k) { return m.get(k, false); } public boolean get(int k, boolean si) { return m.get(k, si); }
    public void put(int k, boolean v) { m.put(k, v); } public void append(int k, boolean v) { m.put(k, v); } public void delete(int k) { m.remove(k); } public void clear() { m.clear(); }
    public int size() { return m.size(); } public int keyAt(int i) { return m.keyAt(i); } public boolean valueAt(int i) { return m.valueAt(i); }
}
