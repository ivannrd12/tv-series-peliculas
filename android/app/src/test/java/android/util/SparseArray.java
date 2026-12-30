package android.util;

import java.util.ArrayList;
import java.util.TreeMap;

/** En las pruebas en el ordenador, lo de Android viene hueco. Media3 (los que entienden .ts, .mkv…) necesita estas clases: aquí, lo justo. */
public class SparseArray<E> {
    private final TreeMap<Integer, E> m = new TreeMap<>();
    public SparseArray() { } public SparseArray(int n) { }
    public E get(int k) { return m.get(k); } public E get(int k, E si) { return m.getOrDefault(k, si); }
    public void put(int k, E v) { m.put(k, v); } public void append(int k, E v) { m.put(k, v); }
    public void remove(int k) { m.remove(k); } public void delete(int k) { m.remove(k); } public void clear() { m.clear(); }
    public int size() { return m.size(); } public int keyAt(int i) { return new ArrayList<>(m.keySet()).get(i); } public E valueAt(int i) { return new ArrayList<>(m.values()).get(i); }
    public int indexOfKey(int k) { int i = new ArrayList<>(m.keySet()).indexOf(k); return i < 0 ? -1 : i; }
    public boolean contains(int k) { return m.containsKey(k); }
}
