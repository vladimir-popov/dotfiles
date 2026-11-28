import { constants } from "node:fs";
import fs from "node:fs/promises";

/** Metadata and traversal relative to an open directory, never to its original path. */
interface DirectoryBackend {
  names(fd: number): Promise<Buffer[]>;
  // A number is a regular file's logical bytes; undefined is a link or special entry.
  entry(fd: number, name: Buffer): Promise<number | "directory" | undefined>;
  descend(
    fd: number,
    name: Buffer,
    visit: (child: number) => Promise<number>,
  ): Promise<number>;
}

/** Flags for opening a real directory without following its final path component. */
export const directoryFlags =
  constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;

function procPath(fd: number, name?: Buffer): Buffer {
  const anchor = Buffer.from(`/proc/self/fd/${fd}`);
  return name ? Buffer.concat([anchor, Buffer.from("/"), name]) : anchor;
}

const linux: DirectoryBackend = {
  names: (fd) => fs.readdir(procPath(fd), { encoding: "buffer" }),
  async entry(fd, name) {
    const stat = await fs.lstat(procPath(fd, name));
    if (stat.isDirectory()) return "directory";
    if (stat.isFile()) return stat.size;
  },
  async descend(fd, name, visit) {
    const child = await fs.open(procPath(fd, name), directoryFlags);
    try {
      return await visit(child.fd);
    } finally {
      await child.close();
    }
  },
};

async function darwinBackend(): Promise<DirectoryBackend> {
  const { default: koffi } = await import("koffi");
  const libc = koffi.load(null);
  // Darwin x64 exports separate legacy and 64-bit-inode functions. arm64 has only inode64.
  const inode64 = process.arch === "x64" ? "$INODE64" : "";
  type Pointer = bigint | null;
  function bind<Args extends unknown[], Result = number>(
    name: string,
    result: string,
    args: Parameters<typeof libc.func>[3],
  ): (...args: Args) => Promise<Result> {
    const call = libc.func(name, result, args).async;
    return (...values) =>
      new Promise((resolve, reject) => {
        call(...values, (error: Error | null, value: Result) =>
          error ? reject(error) : resolve(value),
        );
      });
  }
  const openat = bind<[number, Buffer, number]>("openat", "int", [
    "int",
    "void *",
    "int",
  ]);
  const close = bind<[number]>("close", "int", ["int"]);
  const fdopendir = bind<[number], Pointer>("fdopendir", "void *", ["int"]);
  const closedir = bind<[bigint]>("closedir", "int", ["void *"]);
  const readdir = bind<[bigint, Buffer, Pointer[]]>(
    `readdir_r${inode64}`,
    "int",
    ["void *", "void *", koffi.out(koffi.pointer("void", 2))],
  );
  const fstatat = bind<[number, Buffer, Buffer, number]>(
    `fstatat${inode64}`,
    "int",
    ["int", "void *", "void *", "int"],
  );
  // Darwin sys/fcntl.h; Node does not expose these flags.
  const noFollow = 0x0020; // AT_SYMLINK_NOFOLLOW
  const closeOnExec = 0x01000000; // O_CLOEXEC
  const dot = Buffer.from(".");
  const dotDot = Buffer.from("..");
  const cName = (name: Buffer) => Buffer.concat([name, Buffer.from([0])]);
  async function openChild(fd: number, name: Buffer): Promise<number> {
    const child = await openat(fd, cName(name), directoryFlags | closeOnExec);
    if (child < 0) throw new Error("Cannot open task directory entry");
    return child;
  }
  return {
    async names(fd) {
      // fdopendir takes ownership on success; keep the caller's descriptor intact.
      const listing = await openChild(fd, dot);
      let stream: Pointer = null;
      try {
        stream = await fdopendir(listing);
        if (!stream) throw new Error("Cannot list task directory");
        const names: Buffer[] = [];
        // Darwin inode64 struct dirent (sys/dirent.h): d_namlen at 18, d_name at 21.
        const dirent = Buffer.alloc(1048);
        const result: Pointer[] = [null];
        while (true) {
          if (await readdir(stream, dirent, result))
            throw new Error("Cannot read task directory");
          if (!result[0]) return names;
          const name = dirent.subarray(21, 21 + dirent.readUInt16LE(18));
          if (!name.equals(dot) && !name.equals(dotDot))
            names.push(Buffer.from(name));
        }
      } finally {
        if (stream) await closedir(stream);
        else await close(listing);
      }
    },
    async entry(fd, name) {
      // Darwin inode64 struct stat (sys/stat.h): st_mode at 4, st_size at 96.
      const stat = Buffer.alloc(144);
      if (await fstatat(fd, cName(name), stat, noFollow))
        throw new Error("Cannot inspect task directory entry");
      const type = stat.readUInt16LE(4) & 0o170000;
      if (type === 0o040000) return "directory";
      if (type === 0o100000) return Number(stat.readBigInt64LE(96));
    },
    async descend(fd, name, visit) {
      const child = await openChild(fd, name);
      try {
        return await visit(child);
      } finally {
        await close(child);
      }
    },
  };
}

let backend: Promise<DirectoryBackend> | undefined;

/** Get a descriptor-relative backend, or reject when the host cannot provide one. */
export function anchoredDirectoryBackend(): Promise<DirectoryBackend> {
  if (process.platform === "linux") return Promise.resolve(linux);
  if (process.platform === "darwin" && ["arm64", "x64"].includes(process.arch))
    return (backend ??= darwinBackend());
  return Promise.reject(
    new Error("Descriptor-relative task size is not supported on this host"),
  );
}
