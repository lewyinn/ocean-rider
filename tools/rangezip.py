import io
import urllib.request
import zipfile

BUFFER_SIZE = 1 << 18


class RangeFile(io.RawIOBase):
    def __init__(self, url):
        self.url = url
        self.position = 0
        request = urllib.request.Request(url, method='HEAD')
        self.size = int(urllib.request.urlopen(request, timeout=30).headers['Content-Length'])

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.position

    def seek(self, offset, whence=io.SEEK_SET):
        if whence == io.SEEK_SET:
            self.position = offset
        elif whence == io.SEEK_CUR:
            self.position += offset
        else:
            self.position = self.size + offset
        return self.position

    def readinto(self, buffer):
        if self.position >= self.size:
            return 0
        last_byte = min(self.position + len(buffer), self.size) - 1
        headers = {'Range': f'bytes={self.position}-{last_byte}'}
        request = urllib.request.Request(self.url, headers=headers)
        data = urllib.request.urlopen(request, timeout=60).read()
        buffer[:len(data)] = data
        self.position += len(data)
        return len(data)


def open_zip(url):
    return zipfile.ZipFile(io.BufferedReader(RangeFile(url), BUFFER_SIZE))
