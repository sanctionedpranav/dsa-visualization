import com.sun.source.tree.*;
import com.sun.source.util.*;
import javax.tools.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

public class JavaInstrumenter {
    static class Edit {
        final int start;
        final int end;
        final String text;
        Edit(int start, int end, String text) {
            this.start = start;
            this.end = end;
            this.text = text;
        }
    }

    private static String srcText = "";

    public static void main(String[] args) throws Exception {
        if (args.length < 2) {
            System.err.println("Usage: JavaInstrumenter <input.java> <output.java>");
            System.exit(1);
        }
        Path inPath = Path.of(args[0]);
        Path outPath = Path.of(args[1]);
        String source = Files.readString(inPath, StandardCharsets.UTF_8);
        srcText = source;

        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        DiagnosticCollector<JavaFileObject> diags = new DiagnosticCollector<>();
        try (StandardJavaFileManager fm = compiler.getStandardFileManager(diags, null, StandardCharsets.UTF_8)) {
            Iterable<? extends JavaFileObject> units = fm.getJavaFileObjects(inPath.toFile());
            JavacTask task = (JavacTask) compiler.getTask(null, fm, diags, List.of("-proc:none"), null, units);
            Iterable<? extends CompilationUnitTree> parsed = task.parse();
            CompilationUnitTree unit = parsed.iterator().next();

            List<String> errors = new ArrayList<>();
            for (Diagnostic<? extends JavaFileObject> d : diags.getDiagnostics()) {
                if (d.getKind() == Diagnostic.Kind.ERROR) {
                    errors.add("Line " + d.getLineNumber() + ": " + d.getMessage(null));
                }
            }
            if (!errors.isEmpty()) {
                System.err.println(String.join("\n", errors));
                System.exit(2);
            }

            SourcePositions pos = Trees.instance(task).getSourcePositions();
            LineMap lines = unit.getLineMap();
            List<Edit> edits = new ArrayList<>();

            // Instrument all classes
            for (Tree typeDecl : unit.getTypeDecls()) {
                if (typeDecl instanceof ClassTree ct) {
                    instrumentClass(ct, unit, pos, lines, edits, "");
                }
            }

            String instrumented = applyEdits(source, edits);
            Files.writeString(outPath, instrumented, StandardCharsets.UTF_8);
        }
    }

    private static void instrumentClass(
            ClassTree ct,
            CompilationUnitTree unit,
            SourcePositions pos,
            LineMap lines,
            List<Edit> edits,
            String prefix
    ) {
        String clsName = ct.getSimpleName().toString();
        String fullName = prefix.isEmpty() ? clsName : prefix + "." + clsName;
        for (Tree member : ct.getMembers()) {
            if (member instanceof MethodTree mt) {
                instrumentMethod(mt, unit, pos, lines, edits, fullName);
            } else if (member instanceof ClassTree nested) {
                instrumentClass(nested, unit, pos, lines, edits, fullName);
            }
        }
    }

    private static void instrumentMethod(
            MethodTree mt,
            CompilationUnitTree unit,
            SourcePositions pos,
            LineMap lines,
            List<Edit> edits,
            String clsName
    ) {
        BlockTree body = mt.getBody();
        if (body == null) return;
        int bodyStart = (int) pos.getStartPosition(unit, body);
        int bodyEnd = (int) pos.getEndPosition(unit, body);
        if (bodyStart < 0 || bodyEnd < 0) return;

        String methodName = mt.getName().toString().equals("<init>") ? clsName : mt.getName().toString();
        List<String> params = new ArrayList<>();
        for (VariableTree p : mt.getParameters()) {
            params.add(p.getName().toString());
        }

        List<? extends StatementTree> stmts = body.getStatements();
        int wrapStart = bodyStart + 1;
        boolean hasExplicitConstructorCall = false;
        if (mt.getName().toString().equals("<init>") && !stmts.isEmpty()) {
            StatementTree first = stmts.get(0);
            String firstStr = first.toString().trim();
            if (firstStr.startsWith("super(") || firstStr.startsWith("this(")) {
                hasExplicitConstructorCall = true;
                wrapStart = (int) pos.getEndPosition(unit, first);
            }
        }

        edits.add(new Edit(wrapStart, wrapStart, " __DsaRt.enter(\"" + escape(methodName) + "\"); try { "));
        edits.add(new Edit(bodyEnd - 1, bodyEnd - 1, " } finally { __DsaRt.exit(); } "));

        List<StatementTree> rest = hasExplicitConstructorCall ? new ArrayList<>(stmts.subList(1, stmts.size())) : new ArrayList<>(stmts);
        walkStatements(rest, new ArrayList<>(params), unit, pos, lines, edits);
    }

    private static void walkStatements(
            List<? extends StatementTree> stmts,
            List<String> visibleVars,
            CompilationUnitTree unit,
            SourcePositions pos,
            LineMap lines,
            List<Edit> edits
    ) {
        List<String> scope = new ArrayList<>(visibleVars);
        for (StatementTree stmt : stmts) {
            int s = (int) pos.getStartPosition(unit, stmt);
            int e = (int) pos.getEndPosition(unit, stmt);
            if (s < 0 || e < 0) continue;
            long line = lines.getLineNumber(s);

            if (stmt instanceof VariableTree vt) {
                scope.add(vt.getName().toString());
                int k = Math.min(e, srcText.length()) - 1;
                while (k >= 0 && Character.isWhitespace(srcText.charAt(k))) k--;
                if (k >= 0 && srcText.charAt(k) == ';') {
                    edits.add(new Edit(e, e, buildTraceCall(line, scope)));
                }
            } else if (stmt instanceof BlockTree bt) {
                walkStatements(bt.getStatements(), scope, unit, pos, lines, edits);
            } else if (stmt instanceof IfTree it) {
                edits.add(new Edit(s, s, buildTraceCall(line, scope)));
                handleSubStatement(it.getThenStatement(), scope, unit, pos, lines, edits);
                if (it.getElseStatement() != null) {
                    handleSubStatement(it.getElseStatement(), scope, unit, pos, lines, edits);
                }
            } else if (stmt instanceof ForLoopTree flt) {
                List<String> loopScope = new ArrayList<>(scope);
                for (StatementTree init : flt.getInitializer()) {
                    if (init instanceof VariableTree vt) {
                        loopScope.add(vt.getName().toString());
                    }
                }
                edits.add(new Edit(s, s, buildTraceCall(line, scope)));
                handleLoopBody(flt.getStatement(), loopScope, line, unit, pos, lines, edits);
            } else if (stmt instanceof EnhancedForLoopTree eflt) {
                List<String> loopScope = new ArrayList<>(scope);
                loopScope.add(eflt.getVariable().getName().toString());
                edits.add(new Edit(s, s, buildTraceCall(line, scope)));
                handleLoopBody(eflt.getStatement(), loopScope, line, unit, pos, lines, edits);
            } else if (stmt instanceof WhileLoopTree wlt) {
                edits.add(new Edit(s, s, buildTraceCall(line, scope)));
                handleLoopBody(wlt.getStatement(), scope, line, unit, pos, lines, edits);
            } else if (stmt instanceof DoWhileLoopTree dwlt) {
                edits.add(new Edit(s, s, buildTraceCall(line, scope)));
                handleLoopBody(dwlt.getStatement(), scope, line, unit, pos, lines, edits);
            } else if (stmt instanceof TryTree tt) {
                walkStatements(tt.getBlock().getStatements(), scope, unit, pos, lines, edits);
                for (CatchTree ct : tt.getCatches()) {
                    List<String> catchScope = new ArrayList<>(scope);
                    catchScope.add(ct.getParameter().getName().toString());
                    walkStatements(ct.getBlock().getStatements(), catchScope, unit, pos, lines, edits);
                }
                if (tt.getFinallyBlock() != null) {
                    walkStatements(tt.getFinallyBlock().getStatements(), scope, unit, pos, lines, edits);
                }
            } else if (stmt instanceof ReturnTree || stmt instanceof BreakTree || stmt instanceof ContinueTree || stmt instanceof ThrowTree) {
                edits.add(new Edit(s, s, buildTraceCall(line, scope)));
            } else {
                edits.add(new Edit(e, e, buildTraceCall(line, scope)));
            }
        }
    }

    private static void handleSubStatement(
            StatementTree stmt,
            List<String> scope,
            CompilationUnitTree unit,
            SourcePositions pos,
            LineMap lines,
            List<Edit> edits
    ) {
        if (stmt instanceof BlockTree bt) {
            walkStatements(bt.getStatements(), scope, unit, pos, lines, edits);
        } else {
            int s = (int) pos.getStartPosition(unit, stmt);
            int e = (int) pos.getEndPosition(unit, stmt);
            if (s < 0 || e < 0) return;
            edits.add(new Edit(s, s, " { "));
            walkStatements(List.of(stmt), scope, unit, pos, lines, edits);
            edits.add(new Edit(e, e, " } "));
        }
    }

    private static void handleLoopBody(
            StatementTree stmt,
            List<String> loopScope,
            long loopLine,
            CompilationUnitTree unit,
            SourcePositions pos,
            LineMap lines,
            List<Edit> edits
    ) {
        if (stmt instanceof BlockTree bt) {
            int bs = (int) pos.getStartPosition(unit, bt);
            if (bs >= 0) {
                edits.add(new Edit(bs + 1, bs + 1, buildTraceCall(loopLine, loopScope)));
            }
            walkStatements(bt.getStatements(), loopScope, unit, pos, lines, edits);
        } else {
            int s = (int) pos.getStartPosition(unit, stmt);
            int e = (int) pos.getEndPosition(unit, stmt);
            if (s < 0 || e < 0) return;
            edits.add(new Edit(s, s, " { " + buildTraceCall(loopLine, loopScope)));
            walkStatements(List.of(stmt), loopScope, unit, pos, lines, edits);
            edits.add(new Edit(e, e, " } "));
        }
    }

    private static String buildTraceCall(long line, List<String> vars) {
        LinkedHashSet<String> unique = new LinkedHashSet<>(vars);
        StringBuilder sb = new StringBuilder();
        sb.append(" __DsaRt.trace(").append(line);
        for (String v : unique) {
            if (!v.startsWith("__")) {
                sb.append(", \"").append(escape(v)).append("\", (Object)(").append(v).append(")");
            }
        }
        sb.append("); ");
        return sb.toString();
    }

    private static String escape(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private static String applyEdits(String src, List<Edit> edits) {
        Map<Long, List<String>> grouped = new TreeMap<>(Collections.reverseOrder());
        for (Edit ed : edits) {
            long key = (((long) ed.start) << 32) | (ed.end & 0xffffffffL);
            grouped.computeIfAbsent(key, k -> new ArrayList<>()).add(ed.text);
        }
        StringBuilder sb = new StringBuilder(src);
        for (Map.Entry<Long, List<String>> entry : grouped.entrySet()) {
            int start = (int) (entry.getKey() >> 32);
            int end = (int) (long) entry.getKey();
            String combined = String.join("", entry.getValue());
            sb.replace(start, end, combined);
        }
        return sb.toString();
    }
}

