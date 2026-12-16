# syntax=docker/dockerfile:1.7
FROM debian:bookworm-slim AS docx-guard-build
RUN apt-get update \
    && apt-get install -y --no-install-recommends gcc libc6-dev linux-libc-dev \
    && rm -rf /var/lib/apt/lists/*
# Compile a local-only launcher. No service credentials, network sockets or
# application-tree access; conversion never invokes a shell.
RUN <<'BUILD'
cat >/tmp/avow-docx-guard.c <<'C'
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/landlock.h>
#include <linux/seccomp.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/socket.h>

static void fail(void) { fputs("DOCX isolation unavailable\n", stderr); exit(78); }
static void limit(int resource, rlim_t value) {
  struct rlimit r = {value, value}; if (setrlimit(resource, &r)) fail();
}
static void allow_path(int ruleset, const char *path, __u64 rights, int optional) {
  int fd = open(path, O_PATH | O_CLOEXEC);
  if (fd < 0) { if (optional && errno == ENOENT) return; fail(); }
  struct stat st; if (fstat(fd, &st)) fail();
  if (!S_ISDIR(st.st_mode)) rights &= LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_WRITE_FILE;
  struct landlock_path_beneath_attr rule = { .allowed_access = rights, .parent_fd = fd };
  if (syscall(SYS_landlock_add_rule, ruleset, LANDLOCK_RULE_PATH_BENEATH, &rule, 0)) fail();
  close(fd);
}
int main(int argc, char **argv) {
  if (argc < 3 || argv[1][0] != '/' || argv[2][0] != '/' || getuid() == 0 || geteuid() == 0) fail();
  limit(RLIMIT_AS, 1024ULL * 1024 * 1024);
  limit(RLIMIT_CPU, 90); limit(RLIMIT_FSIZE, 150ULL * 1024 * 1024);
  limit(RLIMIT_NOFILE, 128); limit(RLIMIT_NPROC, 1024); limit(RLIMIT_CORE, 0);
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) || prctl(PR_SET_DUMPABLE, 0)) fail();
  int abi = syscall(SYS_landlock_create_ruleset, NULL, 0, LANDLOCK_CREATE_RULESET_VERSION);
  if (abi < 1) fail();
  __u64 read = LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_READ_DIR;
  __u64 all = read | LANDLOCK_ACCESS_FS_WRITE_FILE | LANDLOCK_ACCESS_FS_REMOVE_DIR |
    LANDLOCK_ACCESS_FS_REMOVE_FILE | LANDLOCK_ACCESS_FS_MAKE_CHAR | LANDLOCK_ACCESS_FS_MAKE_DIR |
    LANDLOCK_ACCESS_FS_MAKE_REG | LANDLOCK_ACCESS_FS_MAKE_SOCK | LANDLOCK_ACCESS_FS_MAKE_FIFO |
    LANDLOCK_ACCESS_FS_MAKE_BLOCK | LANDLOCK_ACCESS_FS_MAKE_SYM | LANDLOCK_ACCESS_FS_EXECUTE;
  if (abi >= 2) all |= (1ULL << 13); /* REFER */
  if (abi >= 3) all |= (1ULL << 14); /* TRUNCATE */
  struct landlock_ruleset_attr rules = { .handled_access_fs = all };
  int fd = syscall(SYS_landlock_create_ruleset, &rules, sizeof(rules), 0);
  if (fd < 0) fail();
  allow_path(fd, argv[1], all & ~LANDLOCK_ACCESS_FS_EXECUTE, 0);
  allow_path(fd, "/usr", read | LANDLOCK_ACCESS_FS_EXECUTE, 0);
  allow_path(fd, "/lib", read | LANDLOCK_ACCESS_FS_EXECUTE, 0);
  allow_path(fd, "/lib64", read | LANDLOCK_ACCESS_FS_EXECUTE, 1);
  allow_path(fd, "/etc/fonts", read, 0);
  allow_path(fd, "/etc/libreoffice", read, 1);
  allow_path(fd, "/etc/ld.so.cache", read, 1);
  allow_path(fd, "/etc/passwd", read, 1);
  allow_path(fd, "/etc/localtime", read, 1);
  allow_path(fd, "/dev/null", read | LANDLOCK_ACCESS_FS_WRITE_FILE, 0);
  allow_path(fd, "/dev/urandom", read, 0);
  allow_path(fd, "/dev/random", read, 1);
  if (syscall(SYS_landlock_restrict_self, fd, 0)) fail();
  close(fd);
  /* Only AF_UNIX sockets. Landlock restricts local socket path access.
     No IPv4, IPv6, raw or netlink sockets, hence no remote fetches. */
  /* Landlock intentionally does not govern access(2). Deny W_OK probes so
     LibreOffice uses OSL_SOCKET_PATH instead of its hard-coded /tmp or
     /var/tmp IPC location. Real file access remains governed by Landlock. */
#define DENY_WRITE_PROBE(number, argument) \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, number, 0, 4), \
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, args[argument])), \
    BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, W_OK, 0, 1), \
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EACCES), \
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr))
  struct sock_filter filter[] = {
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch)),
#if defined(__x86_64__)
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_X86_64, 1, 0),
#elif defined(__aarch64__)
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_AARCH64, 1, 0),
#else
#error Unsupported architecture
#endif
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
    BPF_JUMP(BPF_JMP | BPF_JGE | BPF_K, 0x40000000, 0, 1),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
 #ifdef SYS_access
    DENY_WRITE_PROBE(SYS_access, 1),
 #endif
    DENY_WRITE_PROBE(SYS_faccessat, 2),
 #ifdef SYS_faccessat2
    DENY_WRITE_PROBE(SYS_faccessat2, 2),
 #endif
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_socket, 0, 3),
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, args[0])),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AF_UNIX, 1, 0),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
  };
  struct sock_fprog program = { .len = sizeof(filter) / sizeof(filter[0]), .filter = filter };
  if (prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program)) fail();
  umask(0077);
  execv(argv[2], &argv[2]); fail();
}
C
gcc -O2 -Wall -Wextra -Werror -static -o /avow-docx-guard /tmp/avow-docx-guard.c
BUILD

FROM node:22-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends poppler-utils libreoffice-writer fonts-liberation fonts-dejavu-core fonts-dejavu-extra python3 python3-fitz python3-venv \
    && rm -rf /var/lib/apt/lists/*
# Only Header Swap uses this isolated upstream binding. The system Debian fitz
# binding remains unchanged for the other native document features.
RUN python3 -m venv /opt/estimate-header-python \
    && /opt/estimate-header-python/bin/python -m pip install --no-cache-dir PyMuPDF==1.26.7 \
    && /opt/estimate-header-python/bin/python -c 'import fitz; assert fitz.VersionBind == "1.26.7"; doc = fitz.open(); page = doc.new_page(); page.add_redact_annot(fitz.Rect(0, 0, 10, 10), fill=(1, 1, 1), cross_out=False); page.apply_redactions(images=1, graphics=1)'
ENV ESTIMATE_HEADER_PYTHON=/opt/estimate-header-python/bin/python
COPY --from=docx-guard-build --chmod=0755 /avow-docx-guard /usr/local/bin/avow-docx-guard

WORKDIR /app
COPY . .
RUN npm install -g corepack@latest && corepack pnpm install && corepack pnpm run build

ENV NODE_ENV=production
CMD ["node", "dist/index.js"]
